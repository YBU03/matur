// Uji pembanding M4a: tabel harian, kategori biaya, laporan internal, karyawan/periode laporan, jam penjualan.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const KB = "92c16abe-4946-4598-a70e-df1bf80bf683";
const VERSI = "2026-12-20 03:04:05.123456";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0")); },
  };
}

d("M4a: akunting dasar (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const pg = (f: string, args: unknown[]) => `select ${f}(${args.map((x) => lit(x)).join(", ")})`;

  it("tabel harian & kategori biaya", { timeout: T }, async () => {
    const { banding } = u;
    const tb = (s: unknown) => [`select atur_tabel_harian(${lit(s)}::jsonb)`, (k: Konteks) => R.panggilRpc(k, "atur_tabel_harian", { p_susunan: s })] as const;
    await banding("tabel lengkap", "finance", ...tb({ urutan: ["a", "b"], sembunyi: ["c"], tampil: [], lebar: { a: 120 }, lain: 1 }), { harusOk: true });
    await banding("tabel sebagian", "owner", ...tb({ urutan: null }), { harusOk: true });
    await banding("tabel null", "adminpusat", ...tb(null), { harusOk: true });
    await banding("tabel array", "owner", ...tb([1]), {});
    await banding("tabel hrd", "hrd", ...tb({}), {});
    const tk = (n: unknown, g: unknown) => [pg("tambah_kategori_biaya", [n, g]), (k: Konteks) => R.panggilRpc(k, "tambah_kategori_biaya", { p_nama: n, p_grup: g })] as const;
    await banding("tambah beban", "finance", ...tk("  Biaya Parkir  ", null), { harusOk: true, hasil: samarId });
    await banding("tambah hpp", "owner", ...tk("Susu Segar", "hpp"), { harusOk: true, hasil: samarId });
    await banding("tambah ganda", "owner", ...tk("biaya MARKETING", "beban"), {});
    await banding("tambah pendek", "owner", ...tk(" ab ", "beban"), {});
    await banding("tambah grup salah", "owner", ...tk("Biaya Baru", "aset"), {});
    await banding("tambah kasir", "kasir1", ...tk("Biaya Baru", "beban"), {});
    const gn = (id: unknown, n: unknown) => [pg("ganti_nama_kategori_biaya", [id, n]), (k: Konteks) => R.panggilRpc(k, "ganti_nama_kategori_biaya", { p_id: id, p_nama: n })] as const;
    await banding("ganti nama", "finance", ...gn(KB, "Biaya Promosi & Iklan"), { harusOk: true });
    await banding("ganti sama sendiri", "finance", ...gn(KB, "biaya marketing"), { harusOk: true });
    await banding("ganti bentrok", "finance", ...gn(KB, "Biaya Sewa"), {});
    await banding("ganti hilang", "finance", ...gn("0d000000-0000-4000-8000-000000000b01", "Apa saja"), {});
  });

  it("laporan internal", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture([`insert into laporan_internal(outlet_id, periode, sumber, isian, baseline, snapshot, alasan, updated_at) values ('${o2}', '2026-12-01', 'otomatis', '{"a":1}', '{}', '{"outlet_id":"${o2}","periode":"2026-12-01"}', '', '${VERSI}')`]);
    const sl = (data: unknown, v: unknown) => [`select simpan_laporan_internal(${lit(data)}::jsonb, ${lit(v)}::timestamptz)`, (k: Konteks) => R.panggilRpc(k, "simpan_laporan_internal", { p_data: data, p_versi: v })] as const;
    const data = (o: string, p: string, x: Record<string, unknown> = {}) => ({ outlet_id: o, periode: p, sumber: "manual", isian: { pendapatan: 100 }, baseline: { b: 2 }, snapshot: { outlet_id: o, periode: p, laba: 5 }, alasan: "uji", buka_at: "2027-01-05T10:00:00+07:00", ...x });
    const ok = { ...fx, harusOk: true, abaikan: ["updated_at"], hasil: () => null };
    await banding("simpan baru", "finance", ...sl(data(o1, "2026-12-01"), null), ok);
    await banding("simpan update versi", "owner", ...sl(data(o2, "2026-12-01", { alasan: null }), `${VERSI}+00`), ok);
    await banding("simpan versi lama", "owner", ...sl(data(o2, "2026-12-01"), "2026-12-19T00:00:00Z"), fx);
    await banding("simpan versi null", "owner", ...sl(data(o2, "2026-12-01"), null), fx);
    await banding("simpan tidak cocok", "owner", ...sl(data(o1, "2026-12-01", { snapshot: { outlet_id: o2 } }), null), fx);
    await banding("simpan tanpa sumber", "owner", ...sl(data(o1, "2026-11-01", { sumber: null }), null), fx);
    await banding("simpan reimburse tanpa rincian", "owner", ...sl(data(o1, "2026-11-01", { snapshot: { reimburse: [{ id: "x" }] } }), null), fx);
    await banding("simpan spv", "spv", ...sl(data(o1, "2026-12-01"), null), fx);
    const hl = (o: unknown, p: unknown, v: unknown) => [`select hapus_laporan_internal(${lit(o)}::uuid, ${lit(p)}::date, ${lit(v)}::timestamptz)`, (k: Konteks) => R.panggilRpc(k, "hapus_laporan_internal", { p_outlet: o, p_periode: p, p_versi: v })] as const;
    await banding("hapus versi", "finance", ...hl(o2, "2026-12-01", `${VERSI}Z`), { ...fx, harusOk: true });
    await banding("hapus tanpa versi", "owner", ...hl(o2, "2026-12-01", null), { ...fx, harusOk: true });
    await banding("hapus versi beda", "owner", ...hl(o2, "2026-12-01", "2026-12-01T00:00:00Z"), fx);
    await banding("hapus tidak ada", "owner", ...hl(o1, "2026-12-01", null), fx);
    await banding("hapus hrd", "hrd", ...hl(o2, "2026-12-01", null), fx);
  });

  it("karyawan, periode, jam penjualan", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const tab = (f: string, args: unknown[], casts: string[], named: Record<string, unknown>) =>
      [`select coalesce(json_agg(x), '[]') from (select * from ${f}(${args.map((v, i) => `${lit(v)}::${casts[i]}`).join(", ")})) x`, (k: Konteks) => R.panggilRpc(k, f, named)] as const;
    const fx = fixture([`insert into laporan_internal(outlet_id, periode, sumber, isian, baseline, buka_at, updated_at) values ('${o1}', '2026-10-01', 'manual', '{}', '{}', '2026-11-05 03:00:00', '${VERSI}')`]);
    for (const [s, o, p] of [["finance", o1, "2026-12-01"], ["owner", o2, "2026-12-01"], ["adminpusat", o1, "2026-11-01"], ["owner", o1, "2027-01-01"]] as const)
      await banding(`karyawan ${s} ${p}`, s, ...tab("karyawan_laporan", [o, p], ["uuid", "date"], { p_outlet: o, p_periode: p }), { harusOk: true });
    await banding("karyawan spv", "spv", ...tab("karyawan_laporan", [o1, "2026-12-01"], ["uuid", "date"], { p_outlet: o1, p_periode: "2026-12-01" }), {});
    for (const s of ["finance", "mitra", "manajer", "spv"])
      await banding(`periode ${s}`, s, ...tab("periode_laporan", [o1], ["uuid"], { p_outlet: o1 }), fx);
    await banding("periode o2", "owner", ...tab("periode_laporan", [o2], ["uuid"], { p_outlet: o2 }), { ...fx, harusOk: true });
    const jp = (o: unknown, a: unknown, b: unknown) => [`select jam_penjualan_tanggal(${lit(o)}::uuid, ${lit(a)}::date, ${lit(b)}::date)`, (k: Konteks) => R.panggilRpc(k, "jam_penjualan_tanggal", { p_outlet: o, p_dari: a, p_sampai: b })] as const;
    await banding("jam owner semua", "owner", ...jp(null, "2026-12-01", "2026-12-31"), { harusOk: true });
    await banding("jam kasir outlet", "kasir1", ...jp(o1, "2026-12-25", "2026-12-31"), { harusOk: true });
    await banding("jam kasir semua", "kasir1", ...jp(null, "2026-12-25", "2026-12-31"), { harusOk: true });
    await banding("jam mitra outlet lain", "mitra", ...jp(o2, "2026-12-01", "2026-12-31"), { harusOk: true });
    await banding("jam anon", null, ...jp(o1, "2026-12-01", "2026-12-31"), {});
  });
});
