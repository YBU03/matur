// M5b-2: pengaturan global (maintenance, mode hemat, skema outlet) dan sidik dashboard.
import { createHash } from "node:crypto";
import { aman, aturanTutupBuku, GalatRpc, q, satu, tglOp, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog } from "./umum";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

/** atur_maintenance(p_aktif, p_pesan) */
export async function aturMaintenance(k: Konteks, a: { p_aktif: boolean | null; p_pesan: string | null }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Hanya owner/admin pusat");
  const pesan = a.p_pesan == null ? null : trimPg(a.p_pesan);
  await ubah(k, "perusahaan", "id IS NOT NULL", [], { maintenance: a.p_aktif == null ? null : a.p_aktif ? 1 : 0, maintenance_pesan: pesan === "" ? null : pesan });
  return null;
}

/** status_maintenance() */
export async function statusMaintenance(k: Konteks) {
  const r = (await satu(k, "SELECT COALESCE(MAX(maintenance), 0) aktif, MAX(maintenance_pesan) pesan FROM perusahaan"))!;
  return { aktif: Number(r.aktif) === 1, pesan: r.pesan ?? null };
}

/** (teks)::int ala PostgreSQL */
function intPg(v: unknown): number | null {
  if (v == null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type integer: "${s}"`);
  const n = Number(s);
  if (n > 2147483647 || n < -2147483648) throw new GalatRpc(`value "${s}" is out of range for type integer`);
  return n;
}
const antara = (x: number | null, a: number, b: number) => x == null || (x >= a && x <= b); // NULL → kondisi NULL → tidak raise

/** atur_mode_hemat(p) */
export async function aturModeHemat(k: Konteks, a: { p: unknown }) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  const p = (a.p != null && typeof a.p === "object" && !Array.isArray(a.p) ? a.p : {}) as Json;
  const ada = a.p != null && typeof a.p === "object" && !Array.isArray(a.p);
  if (ada && "aktif" in p && p.aktif !== null && typeof p.aktif !== "boolean") throw new GalatRpc("Isian aktif tidak valid");
  if (ada && p.aktif === null) throw new GalatRpc("Isian aktif tidak valid");
  const menit = intPg(p.menit);
  if (!antara(menit, 2, 120)) throw new GalatRpc("Lama menunggu 2–120 menit");
  const tm = intPg(p.tenang_mulai), ts = intPg(p.tenang_selesai);
  // `a not between .. or b not between ..`: NULL OR TRUE = TRUE
  if (!antara(tm, 0, 23) || !antara(ts, 0, 23)) throw new GalatRpc("Jam tenang 0–23");
  const keluar = intPg(p.keluar_menit) ?? 5;
  if (!antara(keluar, 0, 240)) throw new GalatRpc("Keluar otomatis 0–240 menit");
  const aktif = typeof p.aktif === "boolean" ? p.aktif : null;
  const v = { aktif, menit, tenang_mulai: tm, tenang_selesai: ts, keluar_menit: keluar };
  const lama = (await satu(k, "SELECT mode_hemat FROM perusahaan ORDER BY id LIMIT 1"))?.mode_hemat ?? null;
  await ubah(k, "perusahaan", "TRUE", [], { mode_hemat: v });
  await catatLog(k, "atur_mode_hemat", "perusahaan", "mode_hemat", jsonCol(lama), v);
  return v;
}

/** setelan_mode_hemat() */
export async function setelanModeHemat(k: Konteks) {
  const r = await satu(k, "SELECT mode_hemat FROM perusahaan ORDER BY id LIMIT 1");
  const tersimpan = r?.mode_hemat == null ? {} : jsonCol(r.mode_hemat);
  const dasar = { aktif: true, menit: 10, tenang_mulai: 2, tenang_selesai: 6, keluar_menit: 5 };
  return tersimpan != null && typeof tersimpan === "object" && !Array.isArray(tersimpan) ? { ...dasar, ...tersimpan } : tersimpan;
}

/** atur_skema_outlet(p_outlet, p_skema) */
export async function aturSkemaOutlet(k: Konteks, a: { p_outlet: string | null; p_skema: string | null }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Tidak diizinkan");
  if (a.p_skema != null && !(await satu(k, "SELECT 1 FROM skema_bagi_hasil WHERE id = ? AND deleted_at IS NULL", [a.p_skema]))) throw new GalatRpc("Skema tidak ditemukan");
  if (!(await ubah(k, "outlet", "id = ?", [a.p_outlet], { skema_bagi_hasil_id: a.p_skema })).length) throw new GalatRpc("Outlet tidak ditemukan");
  return null;
}

/** sidik_dashboard() — SECURITY INVOKER: hanya baris sinyal yang boleh dilihat pemanggil. */
export async function sidikDashboard(k: Konteks) {
  const tgl = tglOp(new Date(), await aturanTutupBuku(k));
  const rows = await q(k, `SELECT outlet_id, revisi FROM ${aman("sinyal_dashboard")} s ORDER BY outlet_id`);
  return createHash("md5").update(`${tgl}:${rows.map((r) => `${r.outlet_id}:${r.revisi}`).join(",")}`).digest("hex");
}
