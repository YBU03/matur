// M1: port setujui_laporan_mitra + trigger laporan_bulanan (laporan_reimburse_internal.jaga / audit).
// Fungsi ini SECURITY INVOKER; pemeriksaan peran di awal sama dengan RLS laporan_bulanan/laporan_internal (owner/admin_pusat/finance).
import { randomUUID } from "node:crypto";
import { GalatRpc, keUtcMikro, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, keJsonPg } from "./umum";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const objek = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

/** Kesamaan jsonb (urutan kunci tidak berpengaruh, angka dibandingkan sebagai nilai). */
export function samaJsonb(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return a === b;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => samaJsonb(x, b[i]));
  if (objek(a) && objek(b)) { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every((x) => x in b && samaJsonb(a[x], b[x])); }
  return a === b;
}

/** laporan_reimburse_internal.validasi(d) */
export function validasiReimburse(d: Json) {
  let rows = d.reimburse ?? [];
  if (rows === null) rows = [];
  if (!Array.isArray(rows)) throw new GalatRpc("Rincian reimburse harus berupa daftar");
  if (rows.length > 100) throw new GalatRpc("Maksimal 100 rincian reimburse");
  const seen = new Set<string>();
  const periode = String(d.periode ?? "").slice(0, 7);
  const transfer = Array.isArray(d.transfer) ? d.transfer : [];
  for (const r of rows) {
    if (!objek(r) || !UUID.test(teks(r.id) ?? "") || seen.has(teks(r.id)!)) throw new GalatRpc("Identitas reimburse tidak valid atau berulang");
    seen.add(teks(r.id)!);
    const tgl = teks(r.tanggal) ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl) || tgl.slice(0, 7) !== periode) throw new GalatRpc("Tanggal reimburse harus berada dalam bulan laporan");
    const p = (v: unknown) => [...String(teks(v) ?? "").replace(/^ +| +$/g, "")].length;
    if (p(r.keperluan) < 1 || p(r.keperluan) > 200 || p(r.kategori) < 1 || p(r.kategori) > 120 || typeof r.sudah_tercatat !== "boolean")
      throw new GalatRpc("Lengkapi keperluan, kategori dan status biaya reimburse");
    if (typeof r.jumlah !== "number") throw new GalatRpc("Nominal reimburse harus angka");
    if (r.jumlah <= 0 || r.jumlah > 1e12 || r.jumlah !== Math.round(r.jumlah)) throw new GalatRpc("Nominal reimburse tidak valid");
    if (!/^transfer:[1-9][0-9]{0,3}$/.test(teks(r.penerima_key) ?? "")) throw new GalatRpc("Pilih penerima transfer reimburse");
    const t = transfer[Number(String(r.penerima_key).split(":")[1]) - 1];
    if (t === undefined) throw new GalatRpc("Penerima reimburse tidak ditemukan");
    const atas = objek(t) ? teks(t.atas_nama) : null;
    const nama = atas ? atas : objek(t) ? teks(t.keterangan) : null;
    if ((teks(r.penerima_nama) ?? "") === "" || teks(r.penerima_nama) !== nama) throw new GalatRpc("Penerima berubah. Pilih kembali penerima reimburse");
  }
  const per = (kunci: string) => { const m = new Map<string, number>(); for (const r of rows as Json[]) m.set(teks(r[kunci])!, (m.get(teks(r[kunci])!) ?? 0) + Number(r.jumlah)); return m; };
  const beban = Array.isArray(d.beban) ? (d.beban as unknown[]) : [];
  for (const [kategori, total] of per("kategori")) {
    const ada = beban.filter((b) => objek(b) && teks(b.nama) === kategori).reduce((s: number, b) => s + Number((b as Json).jumlah), 0);
    if (total > ada) throw new GalatRpc(`Reimburse ${kategori} melebihi biaya operasional kategori ini. Periksa pencatatan agar tidak dobel`);
  }
  for (const [penerima, total] of per("penerima_key")) {
    const t = transfer[Number(penerima.split(":")[1]) - 1];
    if (total > Number((objek(t) ? t.jumlah : null) ?? 0)) throw new GalatRpc("Total reimburse melebihi hak transfer penerima");
  }
}

/** laporan_reimburse_internal.jaga() untuk laporan_bulanan (BEFORE INSERT/UPDATE). */
async function jagaReimburse(k: Konteks, baru: Json, lama: Json | null) {
  baru.reimburse = jsonCol(baru.reimburse) ?? [];
  const d = keJsonPg("laporan_bulanan", baru);
  const sekarang = d.reimburse ?? [];
  const sebelum = lama ? (jsonCol(lama.reimburse) ?? []) : [];
  const beda = !samaJsonb(sekarang, sebelum);
  if (!samaJsonb(sekarang, []) || beda) {
    if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Reimburse hanya dikelola Akunting/Pusat");
    validasiReimburse(d);
    if (lama && beda && (await satu(k, "SELECT 1 FROM laporan_bayar WHERE laporan_id = ? AND status = 'tercatat'", [baru.id])))
      throw new GalatRpc("Laporan sudah memiliki pembayaran. Rekonsiliasi atau batalkan catatan pembayaran terkait sebelum merevisi reimburse");
  }
}

/** laporan_reimburse_internal.audit() (AFTER INSERT/UPDATE). */
async function auditReimburse(k: Konteks, baru: Json, lama: Json | null) {
  const sesudah = jsonCol(baru.reimburse) ?? [];
  const sebelum = lama ? (jsonCol(lama.reimburse) ?? []) : [];
  if (!samaJsonb(sesudah, sebelum))
    await catatLog(k, "revisi_reimburse", "laporan_bulanan", `${baru.outlet_id}:${String(baru.periode).slice(0, 10)}`, sebelum, { rincian: sesudah, periode: String(baru.periode).slice(0, 10), outlet_id: baru.outlet_id });
}

// Kolom yang diperbarui ON CONFLICT (sama persis dengan fungsi PG).
const KOLOM_UBAH = ["nama_outlet", "mitra", "pj_laporan", "karyawan", "modal_awal", "persediaan_awal", "pembelian", "persediaan_akhir", "pendapatan", "diskon",
  "persen_sedekah", "sedekah", "beban", "reimburse", "bagi_hasil", "transfer", "tgl_terbit", "kota_terbit", "penandatangan", "jabatan_penandatangan", "catatan",
  "laba_bersih", "tagihan_titipan", "sumber_excel", "rincian_titipan", "mitra_buka_at"];
const TIPE: Record<string, "json" | "waktu" | "tanggal" | "bool" | "biasa"> = {
  karyawan: "json", pendapatan: "json", beban: "json", bagi_hasil: "json", transfer: "json", rincian_titipan: "json", sumber_excel: "json", reimburse: "json",
  created_at: "waktu", deleted_at: "waktu", mitra_buka_at: "waktu", periode: "tanggal", tgl_terbit: "tanggal", mitra_disetujui: "bool",
};
const SEMUA_KOLOM = ["id", "mode", "outlet_id", "periode", "nama_outlet", "mitra", "pj_laporan", "karyawan", "modal_awal", "persediaan_awal", "pembelian", "persediaan_akhir",
  "pendapatan", "diskon", "persen_sedekah", "sedekah", "beban", "bagi_hasil", "transfer", "tgl_terbit", "kota_terbit", "penandatangan", "jabatan_penandatangan", "catatan",
  "created_at", "deleted_at", "laba_bersih", "tagihan_titipan", "rincian_titipan", "mitra_disetujui", "mitra_buka_at", "sumber_excel", "reimburse"];

/** jsonb_populate_record(null::laporan_bulanan, j): kolom yang tidak ada di json = NULL (bukan default). */
function isiBaris(j: Json): Json {
  const out: Json = {};
  for (const c of SEMUA_KOLOM) {
    const v = j[c];
    if (v === undefined || v === null) { out[c] = null; continue; }
    const t = TIPE[c] ?? "biasa";
    out[c] = t === "json" ? v : t === "waktu" ? keUtcMikro(v) : t === "tanggal" ? String(v).slice(0, 10) : t === "bool" ? Boolean(v) : typeof v === "object" ? JSON.stringify(v) : v;
  }
  return out;
}

/** setujui_laporan_mitra(p_outlet, p_periode, p_versi, p_ganti) — terbitkan draft internal menjadi laporan resmi yang bisa dibuka Mitra. */
export async function setujuiLaporanMitra(k: Konteks, a: { p_outlet: string; p_periode: string; p_versi: string; p_ganti?: boolean | null }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Tidak diizinkan");
  const d = await satu(k, "SELECT * FROM laporan_internal WHERE outlet_id = ? AND periode = ? FOR UPDATE", [a.p_outlet, a.p_periode]);
  if (!d || String(d.updated_at) !== keUtcMikro(a.p_versi)) throw new GalatRpc("Draft berubah. Muat ulang dan periksa kembali.");
  if (d.buka_at == null || d.snapshot == null) throw new GalatRpc("Simpan laporan dan tentukan jadwal buka terlebih dahulu.");
  const ada = await satu(k, "SELECT * FROM laporan_bulanan WHERE outlet_id = ? AND periode = ? AND mode = 'asli' FOR UPDATE", [a.p_outlet, a.p_periode]);
  if (!a.p_ganti && ada && ada.deleted_at == null) throw new GalatRpc("Laporan resmi sudah ada. Konfirmasi revisi terlebih dahulu.");
  const snap = jsonCol(d.snapshot) as Json;
  const j: Json = { ...(objek(snap) ? snap : {}) };
  if (j.rincian_titipan === undefined) j.rincian_titipan = []; // coalesce(snapshot->'rincian_titipan','[]'): JSON null tetap null
  Object.assign(j, { id: randomUUID(), outlet_id: a.p_outlet, periode: a.p_periode, mode: "asli", created_at: new Date().toISOString(), deleted_at: null, mitra_disetujui: true, mitra_buka_at: `${String(d.buka_at).replace(" ", "T")}Z` });
  const baru = isiBaris(j);
  await jagaReimburse(k, baru, null); // BEFORE INSERT berjalan sebelum konflik terdeteksi
  if (!ada) {
    const r = await sisip(k, "laporan_bulanan", baru);
    await auditReimburse(k, r, null);
    return r.id;
  }
  const set: Json = Object.fromEntries(KOLOM_UBAH.map((c) => [c, baru[c]]));
  Object.assign(set, { mitra_disetujui: true, deleted_at: null });
  const calon = { ...ada, ...set };
  await jagaReimburse(k, calon, ada);
  const [r] = await ubah(k, "laporan_bulanan", "id = ?", [ada.id], set);
  await auditReimburse(k, r, ada);
  return r.id;
}
