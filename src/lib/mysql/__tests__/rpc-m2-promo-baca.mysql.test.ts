// Uji pembanding M2 batch M: RPC baca promo (daftar, laporan, subsidi, mitra, performa, katalog marketing).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 240000;
const P1 = "0d000000-0000-4000-8000-0000000002a1", P2 = "0d000000-0000-4000-8000-0000000002a2", P3 = "0d000000-0000-4000-8000-0000000002a3";
const R = ["0d000000-0000-4000-8000-0000000002b1", "0d000000-0000-4000-8000-0000000002b2", "0d000000-0000-4000-8000-0000000002b3", "0d000000-0000-4000-8000-0000000002b4"];
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec", M2 = "e1d7a4d1-bfd8-4ff7-860b-a2bafd3f29ab";
const T1 = "2bd7ca6d-5b9f-4954-a927-84b168b690bf", T2 = "df3c55dd-1e63-4ca8-9cae-c35a6a1e8886", T3 = "600151ab-cf3c-4f77-9ad2-67460c5e6372";
const TAG = "46189f74-21f4-4195-b3b7-fc56c8c1fb6d";
// urutan jsonb_agg tanpa ORDER BY (items) tidak dijamin
const urutItems = (h: unknown): unknown => (Array.isArray(h) ? h.map(urutItems) : h && typeof h === "object"
  ? Object.fromEntries(Object.entries(h).map(([k, v]) => [k, k === "items" && Array.isArray(v) ? v.map((x) => JSON.stringify(x)).sort() : urutItems(v)])) : h);

// nama sama (ties) pada ORDER BY nama: urutan PostgreSQL di antara yang sama tidak ditentukan
const samaNama = (h: unknown) => { const x = h as Record<string, { nama: string; id: string }[]> | null; if (!x || typeof x !== "object") return h;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Array.isArray(v) ? [...v].sort((a, b) => (a.nama === b.nama ? (a.id < b.id ? -1 : 1) : 0)) : v])); };

d("M2 batch M: promo baca (PG vs MySQL)", async () => {
  const PB = await import("../rpc/promo-baca");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("promo baca", { timeout: T }, async () => {
    const { banding, id, o1, o2 } = u;
    const [sesi] = (await u.p.query("SELECT id FROM sesi_kas WHERE outlet_id = ? ORDER BY dibuka_at DESC LIMIT 1", [o1]))[0] as { id: string }[];
    const [sesi2] = (await u.p.query("SELECT id FROM sesi_kas WHERE outlet_id = ? ORDER BY dibuka_at DESC LIMIT 1", [o2]))[0] as { id: string }[];
    const IZ = "64abaa5f-6294-407d-8814-53795f1ef685";
    const aturan1 = [{ menu_id: M1, tipe: "persen", nilai: 10 }, { menu_id: M2, tipe: "potongan", nilai: 2000 }];
    const promo = [
      { id: P1, nama: "Promo Uji A", aktif: true, mulai: "2026-12-01", selesai: "2027-01-31", semua_outlet: false, outlet_ids: [o1], aturan: aturan1, kuota: 5, per_menu: true, bersama: false, slot: [], hari: [1, 2, 3, 4, 5, 6, 7], subsidi: false },
      { id: P2, nama: "Promo Uji B", aktif: true, mulai: "2026-12-01", selesai: "2027-01-31", semua_outlet: true, outlet_ids: [], aturan: [{ menu_id: M1, tipe: "persen", nilai: 50 }], kuota: 3, per_menu: false, bersama: true,
        slot: [{ mulai: "22:00", selesai: "02:00" }, { mulai: "00:00", selesai: "23:59" }], hari: [1, 3, 5, 2, 4, 6, 7], subsidi: true },
      { id: P3, nama: "Promo Uji C", aktif: false, mulai: "2026-11-01", selesai: "2026-11-30", semua_outlet: false, outlet_ids: [o2], aturan: [], kuota: null, per_menu: false, bersama: false, slot: [], hari: [6, 7], subsidi: false },
    ];
    const pesanan = [
      { id: R[0], promo_id: P1, outlet: o1, sesi: sesi.id, t: T1, status: "pakai", rincian: { [M1]: 3, [M2]: 1 }, snap: { nama: "Promo Uji A", aturan: aturan1 }, sub: 60000, disk: 6000,
        ker: { items: [{ menu_id: M1, qty: 3, varian_ids: [] }, { menu_id: M2, qty: 1, varian_ids: ["x"] }], kanal: "gofood", diskon: 0 }, kat: { menu: { [M1]: { langsung: 20000, ojol: 25000 }, [M2]: { langsung: 15000, ojol: 18000 } }, varian: { x: 3000 } } },
      { id: R[1], promo_id: P2, outlet: o1, sesi: sesi.id, t: T2, status: "pakai", rincian: { [M1]: 2 }, snap: { nama: "Promo Uji B", subsidi: true }, sub: 40000, disk: 20000,
        ker: { items: [{ menu_id: M1, qty: 2 }], kanal: "langsung", diskon: 0 }, kat: { menu: { [M1]: { langsung: 20000, ojol: 25000 } }, varian: {} } },
      { id: R[2], promo_id: P2, outlet: o2, sesi: sesi2.id, t: T3, status: "pakai", rincian: { [M1]: 1 }, snap: { nama: "Promo Uji B", subsidi: true }, sub: 20000, disk: 10000,
        ker: { items: [{ menu_id: M1, qty: 1 }], kanal: "langsung", diskon: 0 }, kat: { menu: {}, varian: {} } },
      { id: R[3], promo_id: P1, outlet: o1, sesi: sesi.id, t: null, status: "pesan", rincian: { [M1]: 1 }, snap: { nama: "Promo Uji A" }, sub: 20000, disk: 2000, ker: { items: [], kanal: "langsung", diskon: 0 }, kat: {} },
    ];
    const pgPromo = promo.map((p) => `insert into promo_internal.promo(id, nama, aktif, mulai, selesai, semua_outlet, outlet_ids, aturan, kuota, per_menu, bersama, slot, hari, subsidi, diubah_oleh, diubah_at)
      values ('${p.id}', '${p.nama}', ${p.aktif}, '${p.mulai}', '${p.selesai}', ${p.semua_outlet}, array[${p.outlet_ids.map((x) => `'${x}'`).join(",")}]::uuid[], ${lit(p.aturan)}, ${p.kuota ?? "null"}, ${p.per_menu}, ${p.bersama}, ${lit(p.slot)}, '{${p.hari.join(",")}}', ${p.subsidi}, '${id.owner}', '2026-12-2${promo.indexOf(p)} 01:00:00+00')`);
    const pgPes = pesanan.map((r) => `insert into promo_internal.pesanan(id, promo_id, pengguna_id, outlet_id, sesi_id, izin_id, tanggal, sampai_at, status, keranjang, katalog, subtotal, diskon, rincian, snapshot, transaksi_id, dibuat_at)
      values ('${r.id}', '${r.promo_id}', '${id.kasir1}', '${r.outlet}', '${r.sesi}', '${IZ}', '2026-12-30', '2099-01-01 00:00:00+00', '${r.status}', ${lit(r.ker)}, ${lit(r.kat)}, ${r.sub}, ${r.disk}, ${lit(r.rincian)}, ${lit(r.snap)}, ${r.t ? `'${r.t}'` : "null"}, '2026-12-30 01:00:00+00')`);
    const pgLain = [`insert into promo_internal.pelunasan(id, tagihan_id, tanggal, jumlah, catatan, bukti, oleh, created_at) values ('0d000000-0000-4000-8000-0000000002c1', '${TAG}', '2026-12-30', 5000, 'transfer', 'b/1.jpg', '${id.finance}', '2026-12-30 02:00:00+00'), ('0d000000-0000-4000-8000-0000000002c2', '${TAG}', '2026-12-30', 1000, 'batal', 'b/2.jpg', '${id.finance}', '2026-12-30 03:00:00+00')`,
      `update promo_internal.pelunasan set batal_at = '2026-12-30 04:00:00+00', batal_oleh = '${id.finance}', alasan_batal = 'salah' where id = '0d000000-0000-4000-8000-0000000002c2'`,
      `insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru, waktu) values ('${id.finance}', 'edit_tagihan', 'subsidi', '${TAG}', '{"nominal":1}', '{"nominal":2}', '2026-12-30 05:00:00+00')`];
    const isi = {
      pg: ["set session_replication_role = replica", ...pgPromo, ...pgPes, ...pgLain, "set session_replication_role = origin"].join(";\n"),
      my: async (c: PoolConnection) => {
        for (const p of promo) await c.query(`INSERT INTO promo_internal__promo (id, nama, aktif, mulai, selesai, semua_outlet, outlet_ids, aturan, kuota, per_menu, bersama, slot, hari, subsidi, diubah_oleh, diubah_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [p.id, p.nama, p.aktif, p.mulai, p.selesai, p.semua_outlet, JSON.stringify(p.outlet_ids), JSON.stringify(p.aturan), p.kuota, p.per_menu, p.bersama, JSON.stringify(p.slot), JSON.stringify(p.hari), p.subsidi, id.owner, `2026-12-2${promo.indexOf(p)} 01:00:00`]);
        for (const r of pesanan) await c.query(`INSERT INTO promo_internal__pesanan (id, promo_id, pengguna_id, outlet_id, sesi_id, izin_id, tanggal, sampai_at, status, keranjang, katalog, subtotal, diskon, rincian, snapshot, transaksi_id, dibuat_at) VALUES (?, ?, ?, ?, ?, ?, '2026-12-30', '2099-01-01 00:00:00', ?, ?, ?, ?, ?, ?, ?, ?, '2026-12-30 01:00:00')`,
          [r.id, r.promo_id, id.kasir1, r.outlet, r.sesi, IZ, r.status, JSON.stringify(r.ker), JSON.stringify(r.kat), r.sub, r.disk, JSON.stringify(r.rincian), JSON.stringify(r.snap), r.t]);
        await c.query(`INSERT INTO promo_internal__pelunasan (id, tagihan_id, tanggal, jumlah, catatan, bukti, oleh, created_at) VALUES ('0d000000-0000-4000-8000-0000000002c1', ?, '2026-12-30', 5000, 'transfer', 'b/1.jpg', ?, '2026-12-30 02:00:00'), ('0d000000-0000-4000-8000-0000000002c2', ?, '2026-12-30', 1000, 'batal', 'b/2.jpg', ?, '2026-12-30 03:00:00')`, [TAG, id.finance, TAG, id.finance]);
        await c.query("UPDATE promo_internal__pelunasan SET batal_at = '2026-12-30 04:00:00', batal_oleh = ?, alasan_batal = 'salah' WHERE id = '0d000000-0000-4000-8000-0000000002c2'", [id.finance]);
        await c.query(`INSERT INTO log_aktivitas (pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru, waktu) VALUES (?, 'edit_tagihan', 'subsidi', ?, '{"nominal":1}', '{"nominal":2}', '2026-12-30 05:00:00')`, [id.finance, TAG]);
      },
    };
    const o = { ...isi, hasil: urutItems };
    const tiga = (fn: string, f: (k: Konteks, a: never) => Promise<unknown>, ol: string | null, dd: string | null, ss: string | null) =>
      [`select ${fn}(${lit(ol)}, ${lit(dd)}, ${lit(ss)})`, (k: Konteks) => f(k, { o: ol, d: dd, s: ss } as never)] as const;
    const dp = (ol: string | null, man: boolean) => [`select daftar_promo(${lit(ol)}, ${man})`, (k: Konteks) => PB.daftarPromo(k, { o: ol, manajemen: man })] as const;
    for (const siapa of ["owner", "spv", "finance", "kasir1", "marketing", "gudang"]) await banding(`daftar manajemen ${siapa}`, siapa, ...dp(o1, true), { ...o, harusOk: siapa !== "kasir1" });
    for (const siapa of ["kasir1", "kasir2", "barista1", "spv", "mitra"]) await banding(`daftar kasir ${siapa}`, siapa, ...dp(siapa === "kasir2" ? o2 : o1, false), { ...o, harusOk: siapa !== "mitra" });
    for (const [siapa, ol] of [["owner", null], ["spv", o1], ["finance", o2], ["kasir1", o1], ["hrd", o1]] as const) await banding(`laporan ${siapa}`, siapa, ...tiga("laporan_promo", PB.laporanPromo as never, ol, "2026-12-01", "2026-12-31"), { ...o, harusOk: siapa !== "kasir1" });
    await banding("laporan periode", "owner", ...tiga("laporan_promo", PB.laporanPromo as never, null, "2026-01-01", "2027-12-31"), o);
    for (const [siapa, ol] of [["finance", null], ["owner", o1], ["hrd", null]] as const) await banding(`subsidi ${siapa}`, siapa, ...tiga("laporan_subsidi", PB.laporanSubsidi as never, ol, "2026-12-01", "2026-12-31"), { ...o, harusOk: siapa !== "hrd" });
    for (const [siapa, ol] of [["mitra", o1], ["mitra2", o2], ["mitra", o2], ["owner", o2], ["kasir1", o1]] as const) await banding(`mitra ${siapa}`, siapa, ...tiga("promo_mitra", PB.promoMitra as never, ol, "2026-12-01", "2026-12-31"), { ...o, harusOk: !(siapa === "kasir1" || (siapa === "mitra" && ol === o2)) });
    await banding("mitra periode", "mitra", ...tiga("promo_mitra", PB.promoMitra as never, o1, "2026-01-01", "2026-12-31"), o);
    for (const [siapa, ol] of [["owner", null], ["spv", o1], ["finance", o2], ["kasir1", o1]] as const) await banding(`performa ${siapa}`, siapa, ...tiga("performa_promo", PB.performaPromo as never, ol, "2026-12-28", "2027-01-02"), { ...o, harusOk: siapa !== "kasir1" });
    for (const siapa of ["marketing", "owner", "kasir1"]) await banding(`katalog ${siapa}`, siapa, "select katalog_promo_marketing()", (k: Konteks) => PB.katalogPromoMarketing(k), { hasil: samaNama, harusOk: siapa !== "kasir1" });
  });
});
