// Uji pembanding M3b: stok outlet (realtime, kartu harian, susulan, transfer, tujuan).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const B1 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e", B2 = "cc5d622b-5b12-4901-a634-48f5edf8f8c8", B3 = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/\btrue\b/g, "1").replace(/\bfalse\b/g, "0")); },
  };
}
// urutan baris pada ORDER BY tanggal/qty yang sama tidak ditentukan di PostgreSQL
const urut = (kunci: string, f: (x: Record<string, unknown>) => string) => (h: unknown) => {
  const x = h as Record<string, unknown> | null;
  return x && Array.isArray(x[kunci]) ? { ...x, [kunci]: [...(x[kunci] as Record<string, unknown>[])].sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0)) } : h;
};

d("M3b: stok outlet (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, pgArgs: string) => [`select ${nama}(${pgArgs})`, (k: Konteks) => R.panggilRpc(k, nama, args)] as const;
  const mut = (o: string, n: number, bahan: string, jml: string, jenis: string, t: string) =>
    `insert into mutasi_stok(id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan, created_at) values ('0d000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}', 'asli', ${o ? `'${o}'` : "null"}, '${bahan}', ${jml}, '${jenis}', null, 'uji', '${t}')`;

  it("baca stok outlet", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const now = new Date(Date.now() - 3600e3).toISOString().replace("T", " ").slice(0, 19);
    const fx = fixture([
      mut(o1, 1, B1, "25.5", "kiriman_masuk", "2026-12-28 02:00:00"), mut(o1, 2, B1, "-3.25", "waste", "2026-12-28 21:00:00"),
      mut(o1, 3, B2, "-1.5", "marketing", "2026-12-29 10:00:00"), mut(o1, 4, B2, "4", "opname", "2026-12-29 19:30:00"),
      mut(o1, 5, B3, "-2", "koreksi", "2026-12-30 01:00:00"), mut(o1, 6, B3, "-7", "transfer_keluar", "2026-12-30 05:00:00"),
      mut(o1, 7, B1, "12", "pembelian", now), mut(o2, 8, B2, "9", "transfer_masuk", "2026-12-27 04:00:00"), mut("", 9, B1, "100", "pembelian", "2026-12-20 04:00:00"),
      `update bahan set harga_pokok = 0, harga_beli = 10000, konversi = 3 where id = '${B2}'`,
      `update setelan_stok_outlet set aktif = false, minimum = 5 where outlet_id = '${o1}' and bahan_id = '${B1}'`,
    ]);
    const shift = urut("shift", (x) => String(x.dibuka_at) + String(x.id));
    for (const [siapa, o] of [["owner", o1], ["spv", o2], ["kasir1", o1], ["kasir1", o2], ["finance", null], ["kasir1", null], [null, o1]] as const) {
      await banding(`stok_realtime ${siapa} ${o}`, siapa, ...rpc("stok_realtime", { p_outlet: o }, o ? `'${o}'` : "null"), { ...fx, hasil: shift });
    }
    await banding("stok_realtime simulasi", "owner", ...rpc("stok_realtime", { p_outlet: o1, p_mode: "simulasi" }, `'${o1}', 'simulasi'`), fx);
    await banding("stok_realtime mode salah", "owner", ...rpc("stok_realtime", { p_outlet: o1, p_mode: "x" }, `'${o1}', 'x'`), fx);
    const hari = urut("hari", (x) => String(x.tanggal) + String(x.bahan_id));
    for (const [siapa, o] of [["owner", o1], ["spv", o1], ["hrd", o2], ["kasir1", o1], ["manajer", o1], ["mitra", o1]] as const) {
      for (const [aw, ak] of [["2026-12-01", "2026-12-30"], ["2026-12-28", "2026-12-29"], ["2026-12-30", "2026-12-01"], ["2026-09-01", "2026-12-30"], ["2026-12-01", "2027-02-01"], [null, "2026-12-30"]]) {
        await banding(`kartu ${siapa} ${aw}-${ak}`, siapa, ...rpc("kartu_stok_harian", { p_outlet: o, p_awal: aw, p_akhir: ak }, `'${o}', ${aw ? `'${aw}'` : "null"}, '${ak}'`), { ...fx, hasil: hari });
      }
    }
    await banding("kartu outlet null", "owner", ...rpc("kartu_stok_harian", { p_outlet: null, p_awal: "2026-12-01", p_akhir: "2026-12-02" }, "null, '2026-12-01', '2026-12-02'"), fx);
    const menu = urut("menu", (x) => String(x.nama));
    for (const [siapa, o] of [["owner", o1], ["spv", o2], ["kasir1", o2], [null, o1]] as const) {
      await banding(`belum terpotong ${siapa}`, siapa, ...rpc("stok_belum_terpotong", { p_outlet: o, p_dari: "2026-12-01", p_sampai: "2026-12-30" }, `'${o}', '2026-12-01', '2026-12-30'`), { ...fx, hasil: menu });
    }
    await banding("belum terpotong default", "owner", ...rpc("stok_belum_terpotong", { p_outlet: o1 }, `'${o1}'`), { ...fx, hasil: menu });
    await banding("belum terpotong sempit", "finance", ...rpc("stok_belum_terpotong", { p_outlet: o2, p_dari: "2026-12-29", p_sampai: "2026-12-29" }, `'${o2}', '2026-12-29', '2026-12-29'`), { ...fx, hasil: menu });
    for (const siapa of ["owner", "spv", "kasir1", "manajer", null] as const) {
      await banding(`menu belum ${siapa}`, siapa, ...rpc("menu_belum_terpotong", { p_menu: M1 }, `'${M1}'`), fx);
    }
    for (const siapa of ["owner", "spv", "kasir1", "marketing", null] as const) await banding(`tujuan ${siapa}`, siapa, ...rpc("tujuan_stok_outlet", {}, ""), fx);
  });

  it("tulis susulan & transfer", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture([`update bahan set harga_pokok = 1234.5 where id = '${B1}'`]);
    const ps = (o: string, aw: string | null, ak: string | null) => rpc("potong_susulan_stok", { p_outlet: o, p_dari: aw, p_sampai: ak, p_kunci: "k1" }, `'${o}', ${aw ? `'${aw}'` : "null"}, ${ak ? `'${ak}'` : "null"}, 'k1'`);
    await banding("susulan owner", "owner", ...ps(o1, "2026-12-28", "2026-12-30"), { ...fx, harusOk: true });
    await banding("susulan finance kosong", "finance", ...ps(o2, "2025-01-01", "2025-01-02"), { ...fx, harusOk: true });
    await banding("susulan rentang", "owner", ...ps(o1, "2026-12-30", "2026-12-01"), fx);
    await banding("susulan null", "owner", ...ps(o1, null, "2026-12-01"), fx);
    await banding("susulan spv", "spv", ...ps(o1, "2026-12-28", "2026-12-30"), fx);

    const tr = (dari: string, ke: string, items: unknown, cat: string | null) => rpc("transfer_stok_outlet", { p_dari: dari, p_ke: ke, p_items: items, p_catatan: cat }, `'${dari}', '${ke}', ${lit(items)}, ${cat == null ? "null" : `'${cat}'`}`);
    const ok = { ...fx, harusOk: true, hasil: samarId };
    await banding("transfer gudang", "gudang", ...tr(o1, o2, [{ bahan_id: B1, jumlah: 2.5 }, { bahan_id: B2, jumlah: "3" }], "  kirim  "), ok);
    await banding("transfer spv", "spv", ...tr(o2, o1, [{ bahan_id: B3, jumlah: 1 }], " "), ok);
    await banding("transfer sama", "owner", ...tr(o1, o1, [{ bahan_id: B1, jumlah: 1 }], null), fx);
    await banding("transfer kosong", "owner", ...tr(o1, o2, [], null), fx);
    await banding("transfer bukan array", "owner", ...tr(o1, o2, { a: 1 }, null), fx);
    await banding("transfer jumlah 0", "owner", ...tr(o1, o2, [{ bahan_id: B1, jumlah: 1 }, { bahan_id: B2, jumlah: 0 }], null), fx);
    await banding("transfer jumlah salah", "owner", ...tr(o1, o2, [{ bahan_id: B1, jumlah: "abc" }], null), fx);
    await banding("transfer kasir", "kasir1", ...tr(o1, o2, [{ bahan_id: B1, jumlah: 1 }], null), fx);
    await banding("transfer spv lain", "spv", ...tr("0d000000-0000-4000-8000-0000000003f1", o1, [{ bahan_id: B1, jumlah: 1 }], null), fx);
  });
});
