// Uji pembanding M2 batch N: promo tulis (simpan_promo, arsip_promo, pesan_promo, lepas_promo_tercatat),
// log reservasi promo, dan pemulihan transaksi berpromo (cek_kuota).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 400000;
const PA = "0d000000-0000-4000-8000-0000000003a1", PR = "0d000000-0000-4000-8000-0000000003a2", PV = "0d000000-0000-4000-8000-0000000003a3", PS = "0d000000-0000-4000-8000-0000000003a4";
const R1 = "0d000000-0000-4000-8000-0000000003b1", R2 = "0d000000-0000-4000-8000-0000000003b2", R3 = "0d000000-0000-4000-8000-0000000003b3";
const BARU = "0d000000-0000-4000-8000-0000000003c1";
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec", M2 = "e1d7a4d1-bfd8-4ff7-860b-a2bafd3f29ab";
const V1 = "ea26cae6-1714-4f41-ab7c-a19de1b7be81", VX = "9bf27a67-daba-427b-8352-70cff0fa6818", VM2 = "24648ede-3acb-463e-94b8-f29a7a734a58";
const T1 = "2bd7ca6d-5b9f-4954-a927-84b168b690bf";
const IZ = "64abaa5f-6294-407d-8814-53795f1ef685";
type Json = Record<string, unknown>;

d("M2 batch N: promo tulis (PG vs MySQL)", async () => {
  const PW = await import("../rpc/promo-tulis");
  const TR = await import("../rpc/transaksi");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("promo tulis", { timeout: T }, async () => {
    const { banding, id, o1, o2 } = u;
    const SESI = "39d37d34-9eb6-450b-8a07-929a3886c6ee";
    const aturanA = [{ menu_id: M1, jenis: "persen", nilai: 10 }, { menu_id: M2, jenis: "potongan", nilai: 2000, varian_ids: [VM2] }];
    const slot = [{ mulai: "00:00:00", selesai: "23:59:59" }];
    const promo = [
      { id: PA, nama: "Uji Tulis A", aktif: true, semua: false, outlet: [o1], aturan: aturanA, kuota: 3, per_menu: true, bersama: false, cakupan: "item", voucher: null, minimum: 0, dasar: "menu", batas: null, kanal: [] as string[], subsidi: false, arsip: false, manual: false },
      { id: PR, nama: "Uji Arsip", aktif: false, semua: false, outlet: [o1], aturan: aturanA, kuota: null, per_menu: false, bersama: false, cakupan: "item", voucher: null, minimum: 0, dasar: "menu", batas: null, kanal: [], subsidi: false, arsip: true, manual: false },
      { id: PV, nama: "Uji Voucher", aktif: true, semua: true, outlet: [], aturan: [{ menu_id: M1, jenis: "potongan", nilai: 1 }, { menu_id: M2, jenis: "potongan", nilai: 1 }], kuota: 2, per_menu: false, bersama: true, cakupan: "transaksi", voucher: 5000, minimum: 25000, dasar: "keranjang", batas: 3000, kanal: ["langsung"], subsidi: false, arsip: false, manual: true },
      { id: PS, nama: "Uji Gratis", aktif: true, semua: false, outlet: [o2], aturan: [{ menu_id: M1, jenis: "gratis", nilai: 1 }], kuota: null, per_menu: false, bersama: false, cakupan: "item", voucher: null, minimum: 0, dasar: "menu", batas: null, kanal: [], subsidi: true, arsip: false, manual: false },
    ];
    const ker = { items: [{ menu_id: M1, qty: 1, varian_ids: [] }], kanal: "langsung", diskon: 0 };
    const pesanan = [
      { id: R1, promo: PA, oleh: id.tablet, status: "pesan", t: null as string | null },
      { id: R2, promo: PA, oleh: id.kasir1, status: "pesan", t: null },
      { id: R3, promo: PA, oleh: id.tablet, status: "lepas", t: T1 },
    ];
    const pgIsi = [
      "set session_replication_role = replica",
      ...promo.map((p) => `insert into promo_internal.promo(id, nama, aktif, mulai, selesai, semua_outlet, outlet_ids, aturan, kuota, per_menu, bersama, boleh_manual, slot, hari, subsidi, cakupan, nilai_voucher, minimum_belanja, dasar_minimum, batas_diskon, kanal_ids, versi, diubah_oleh, diubah_at, diarsipkan_at, diarsipkan_oleh, diarsipkan_nama)
        values ('${p.id}', '${p.nama}', ${p.aktif}, '2026-12-01', '2027-01-31', ${p.semua}, array[${p.outlet.map((x) => `'${x}'`).join(",")}]::uuid[], ${lit(p.aturan)}, ${p.kuota ?? "null"}, ${p.per_menu}, ${p.bersama}, ${p.manual}, ${lit(slot)}, '{1,2,3,4,5,6,7}', ${p.subsidi}, '${p.cakupan}', ${p.voucher ?? "null"}, ${p.minimum}, '${p.dasar}', ${p.batas ?? "null"}, array[${p.kanal.map((x) => `'${x}'`).join(",")}]::text[], 4, '${id.owner}', '2026-12-20 01:00:00+00', ${p.arsip ? `'2026-12-21 01:00:00+00', '${id.owner}', 'Owner'` : "null, null, null"})`),
      ...pesanan.map((r) => `insert into promo_internal.pesanan(id, promo_id, pengguna_id, outlet_id, sesi_id, izin_id, tanggal, sampai_at, status, keranjang, katalog, subtotal, diskon, rincian, snapshot, transaksi_id, dibuat_at)
        values ('${r.id}', '${r.promo}', '${r.oleh}', '${o1}', '${SESI}', '${IZ}', public.tgl_op(now()), '2099-01-01 00:00:00+00', '${r.status}', ${lit(ker)}, '{}', 16000, 1600, ${lit({ [M1]: 1 })}, ${lit({ nama: "Uji Tulis A", sisa: { [M1]: 2 }, subsidi: false })}, ${r.t ? `'${r.t}'` : "null"}, '2026-12-30 01:00:00+00')`),
      "set session_replication_role = origin",
    ].join(";\n");
    const myIsi = async (c: PoolConnection) => {
      for (const p of promo) await c.query(`INSERT INTO promo_internal__promo (id, nama, aktif, mulai, selesai, semua_outlet, outlet_ids, aturan, kuota, per_menu, bersama, boleh_manual, slot, hari, subsidi, cakupan, nilai_voucher, minimum_belanja, dasar_minimum, batas_diskon, kanal_ids, versi, diubah_oleh, diubah_at, diarsipkan_at, diarsipkan_oleh, diarsipkan_nama)
        VALUES (?, ?, ?, '2026-12-01', '2027-01-31', ?, ?, ?, ?, ?, ?, ?, ?, '[1,2,3,4,5,6,7]', ?, ?, ?, ?, ?, ?, ?, 4, ?, '2026-12-20 01:00:00', ?, ?, ?)`,
      [p.id, p.nama, p.aktif, p.semua, JSON.stringify(p.outlet), JSON.stringify(p.aturan), p.kuota, p.per_menu, p.bersama, p.manual, JSON.stringify(slot), p.subsidi, p.cakupan, p.voucher, p.minimum, p.dasar, p.batas, JSON.stringify(p.kanal), id.owner,
        p.arsip ? "2026-12-21 01:00:00" : null, p.arsip ? id.owner : null, p.arsip ? "Owner" : null]);
      const tgl = (await import("../rpc/dasar")).tglOp(new Date(), { jam: 3, mulai: "2026-11-02" });
      for (const r of pesanan) await c.query(`INSERT INTO promo_internal__pesanan (id, promo_id, pengguna_id, outlet_id, sesi_id, izin_id, tanggal, sampai_at, status, keranjang, katalog, subtotal, diskon, rincian, snapshot, transaksi_id, dibuat_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, '2099-01-01 00:00:00', ?, ?, '{}', 16000, 1600, ?, ?, ?, '2026-12-30 01:00:00')`,
      [r.id, r.promo, r.oleh, o1, SESI, IZ, tgl, r.status, JSON.stringify(ker), JSON.stringify({ [M1]: 1 }), JSON.stringify({ nama: "Uji Tulis A", sisa: { [M1]: 2 }, subsidi: false }), r.t]);
    };
    const isi = { pg: pgIsi, my: myIsi };

    // ---------- simpan_promo ----------
    const sp = (p: Json) => [`select simpan_promo(${lit(p)})`, (k: Konteks) => PW.simpanPromo(k, { p })] as const;
    const dasarP = { nama: "  Promo Baru  ", aktif: true, mulai: "2026-12-01", selesai: "2026-12-31", jam_mulai: "08:00", jam_selesai: "22:00", outlet_ids: [o1], aturan: [{ menu_id: M1, jenis: "persen", nilai: 15 }] };
    const sid = { ...isi, hasil: samarId };
    await banding("simpan baru owner", "owner", ...sp(dasarP), { ...sid, harusOk: true });
    await banding("simpan baru slot+hari", "owner", ...sp({ ...dasarP, slot: [{ mulai: "20:00", selesai: "02:00" }, { mulai: "09:00:00", selesai: "11:00" }], hari: [5, "1", 3, 1], kuota: "4", per_menu: true, bersama: true, boleh_manual: true }), { ...sid, harusOk: true });
    await banding("simpan voucher", "owner", ...sp({ ...dasarP, semua_outlet: true, outlet_ids: [], cakupan: "transaksi", nilai_voucher: 5000, minimum_belanja: 35000, batas_diskon: "3000", dasar_minimum: "keranjang", kanal_ids: ["ruma_app", "langsung", "langsung"] }), { ...sid, harusOk: true });
    await banding("simpan gratis subsidi", "owner", ...sp({ ...dasarP, aturan: [{ menu_id: M1, jenis: "gratis", nilai: 1 }], subsidi: true, nama_subsidi: "  " }), { ...sid, harusOk: true });
    await banding("simpan spv o1", "spv", ...sp(dasarP), { ...sid, harusOk: true });
    await banding("simpan varian", "owner", ...sp({ ...dasarP, aturan: [{ menu_id: M1, jenis: "harga_akhir", nilai: 9000, varian_ids: [V1] }] }), { ...sid, harusOk: true });
    const gagal: [string, string, Json][] = [
      ["spv semua", "spv", { ...dasarP, semua_outlet: true }], ["kasir", "kasir1", dasarP], ["tanpa outlet", "owner", { ...dasarP, outlet_ids: [] }],
      ["outlet salah", "owner", { ...dasarP, outlet_ids: ["00000000-0000-4000-8000-000000000000"] }], ["uuid salah", "owner", { ...dasarP, outlet_ids: ["x"] }],
      ["aturan kosong", "owner", { ...dasarP, aturan: [] }], ["aturan dobel", "owner", { ...dasarP, aturan: [{ menu_id: M1, jenis: "persen", nilai: 1 }, { menu_id: M1, jenis: "persen", nilai: 2 }] }],
      ["menu salah", "owner", { ...dasarP, aturan: [{ menu_id: T1, jenis: "persen", nilai: 1 }] }], ["persen >100", "owner", { ...dasarP, aturan: [{ menu_id: M1, jenis: "persen", nilai: 101 }] }],
      ["nilai desimal", "owner", { ...dasarP, aturan: [{ menu_id: M1, jenis: "persen", nilai: "1.5" }] }], ["varian bukan array", "owner", { ...dasarP, aturan: [{ menu_id: M1, jenis: "persen", nilai: 5, varian_ids: "x" }] }],
      ["varian salah menu", "owner", { ...dasarP, aturan: [{ menu_id: M1, jenis: "persen", nilai: 5, varian_ids: [VM2] }] }], ["gratis tanpa subsidi", "owner", { ...dasarP, aturan: [{ menu_id: M1, jenis: "gratis", nilai: 1 }] }],
      ["slot sama", "owner", { ...dasarP, slot: [{ mulai: "08:00", selesai: "08:00:00" }] }], ["slot 7", "owner", { ...dasarP, slot: Array(7).fill({ mulai: "08:00", selesai: "09:00" }) }],
      ["hari kosong", "owner", { ...dasarP, hari: [] }], ["hari 8", "owner", { ...dasarP, hari: [8] }], ["jam terbalik", "owner", { ...dasarP, jam_mulai: "22:00", jam_selesai: "08:00" }],
      ["tanggal salah", "owner", { ...dasarP, mulai: "kemarin" }], ["tanpa nama", "owner", { ...dasarP, nama: null }], ["voucher tanpa nilai", "owner", { ...dasarP, cakupan: "transaksi" }],
      ["kanal salah", "owner", { ...dasarP, kanal_ids: ["warung"] }], ["dasar salah", "owner", { ...dasarP, dasar_minimum: "semua" }],
      ["edit tidak ada", "owner", { ...dasarP, id: BARU, versi: 1 }], ["edit versi", "owner", { ...dasarP, id: PA, versi: 3 }], ["edit arsip", "owner", { ...dasarP, id: PR, versi: 4 }],
      ["edit spv o2", "spv", { ...dasarP, id: PS, versi: 4, outlet_ids: [o2] }],
    ];
    for (const [n, s, p] of gagal) await banding(`simpan gagal ${n}`, s, ...sp(p), isi);
    // edit: cakupan/batas/kanal berubah melepas reservasi (log alasan sistem), nilai lama tercatat
    await banding("edit A sama", "owner", ...sp({ ...dasarP, id: PA, versi: 4, outlet_ids: [o1], slot, kuota: 3, per_menu: true }), { ...isi, harusOk: true });
    await banding("edit A batas", "owner", ...sp({ ...dasarP, id: PA, versi: 4, batas_diskon: 5000 }), { ...isi, harusOk: true });
    await banding("edit A voucher", "spv", ...sp({ ...dasarP, id: PA, versi: 4, cakupan: "transaksi", nilai_voucher: 3000, hari: [2] }), { ...isi, harusOk: true });
    await banding("edit V kanal", "owner", ...sp({ ...dasarP, id: PV, versi: 4, semua_outlet: true, outlet_ids: [], cakupan: "transaksi", nilai_voucher: 5000, kanal_ids: ["langsung"], batas_diskon: 3000, dasar_minimum: "keranjang" }), { ...isi, harusOk: true });
    await banding("edit V kanal beda", "owner", ...sp({ ...dasarP, id: PV, versi: 4, cakupan: "transaksi", nilai_voucher: 5000, kanal_ids: ["gofood"] }), { ...isi, harusOk: true });

    // ---------- arsip_promo ----------
    const ap = (i: string, v: number | null, pul: boolean | null) => [`select arsip_promo(${lit(i)}, ${v ?? "null"}, ${pul ?? "null"})`, (k: Konteks) => PW.arsipPromo(k, { i, v, pulihkan: pul })] as const;
    await banding("arsip A", "owner", ...ap(PA, 4, false), { ...isi, harusOk: true });
    await banding("arsip A spv", "spv", ...ap(PA, 4, false), { ...isi, harusOk: true });
    await banding("pulihkan R", "hrd", ...ap(PR, 4, true), { ...isi, harusOk: true });
    for (const [n, s, i, v, pul] of [["versi", "owner", PA, 3, false], ["null", "owner", PA, 4, null], ["sudah", "owner", PR, 4, false], ["bukan arsip", "owner", PA, 4, true],
      ["tidak ada", "owner", BARU, 1, false], ["kasir", "kasir1", PA, 4, false], ["spv semua", "spv", PV, 4, false], ["spv o2", "spv", PS, 4, false]] as const)
      await banding(`arsip gagal ${n}`, s, ...ap(i, v, pul), isi);

    // ---------- lepas_promo_tercatat ----------
    const lp = (i: string, al: string | null) => [`select lepas_promo_tercatat(${lit(i)}, ${lit(al)})`, (k: Konteks) => PW.lepasPromoTercatat(k, { i, alasan: al })] as const;
    await banding("lepas tablet", "tablet", ...lp(R1, "keranjang_berubah"), isi);
    await banding("lepas orang lain", "tablet", ...lp(R2, "kasir_melepas"), isi);
    await banding("lepas sudah", "tablet", ...lp(R3, "harga_berubah"), isi);
    await banding("lepas alasan", "tablet", ...lp(R1, "bosan"), isi);
    await banding("lepas null", "tablet", ...lp(R1, null), isi);

    // ---------- pesan_promo ----------
    const dasarQ = (x: Json): Json => ({ outlet_id: o1, sesi_id: SESI, izin_id: IZ, device_token: "rahasia-uji", pos_token: "token-uji", kanal: "langsung", promo_id: PA, request_id: BARU,
      items: [{ menu_id: M1, qty: 2 }, { menu_id: M2, qty: 1, varian_ids: [VM2] }], ...x });
    const pp = (p: Json) => [`select pesan_promo(${lit(p)})`, (k: Konteks) => PW.pesanPromo(k, { p })] as const;
    await banding("pesan A", "tablet", ...pp(dasarQ({})), { ...isi, harusOk: true });
    await banding("pesan A lebih", "tablet", ...pp(dasarQ({ items: [{ menu_id: M1, qty: 5 }, { menu_id: M2, qty: 1 }] })), isi);
    await banding("pesan A extra", "tablet", ...pp(dasarQ({ items: [{ menu_id: M1, qty: 1, varian_ids: [VX, VX] }], kanal: "gofood" })), { ...isi, harusOk: true });
    await banding("pesan voucher", "tablet", ...pp(dasarQ({ promo_id: PV, diskon: 1000, items: [{ menu_id: M1, qty: 1 }, { menu_id: M2, qty: 1 }] })), { ...isi, harusOk: true });
    await banding("pesan voucher minimum", "tablet", ...pp(dasarQ({ promo_id: PV, items: [{ menu_id: M1, qty: 1 }] })), isi);
    await banding("pesan voucher kanal", "tablet", ...pp(dasarQ({ promo_id: PV, kanal: "gofood", items: [{ menu_id: M1, qty: 2 }] })), isi);
    await banding("pesan ulang", "tablet", ...pp(dasarQ({ request_id: R1, items: [{ menu_id: M1, qty: 1 }] })), { ...isi, harusOk: true });
    await banding("pesan ulang beda", "tablet", ...pp(dasarQ({ request_id: R1, items: [{ menu_id: M1, qty: 2 }] })), isi);
    await banding("pesan ulang lepas", "tablet", ...pp(dasarQ({ request_id: R3, items: [{ menu_id: M1, qty: 1 }] })), isi);
    for (const [n, x] of [["offline", { sinkron_offline: true }], ["token", { pos_token: "salah" }], ["perangkat", { device_token: "salah" }], ["arsip", { promo_id: PR }],
      ["outlet lain", { promo_id: PS }], ["manual", { diskon: 500 }], ["keranjang kosong", { items: [] }], ["qty 0", { items: [{ menu_id: M1, qty: 0 }] }],
      ["menu luar", { items: [{ menu_id: T1, qty: 1 }] }], ["varian luar", { items: [{ menu_id: M1, qty: 1, varian_ids: [VM2] }] }], ["tanpa promo", { items: [{ menu_id: M2, qty: 1 }] }],
      ["extra 11", { items: [{ menu_id: M1, qty: 1, varian_ids: Array(11).fill(VX) }] }]] as [string, Json][])
      await banding(`pesan gagal ${n}`, "tablet", ...pp(dasarQ(x)), isi);
    await banding("pesan kasir hp", "kasir1", ...pp(dasarQ({})), isi);

    // ---------- pemulihan transaksi berpromo (promo_internal.status_transaksi) ----------
    const pulih = (aksi: "void" | "pulih") => {
      const pg = aksi === "void" ? `select hapus_transaksi('${T1}', 'uji hapus promo')` : `select pulihkan_transaksi('${T1}')`;
      return [pg, (k: Konteks) => (aksi === "void" ? TR.hapusTransaksi(k, { p_id: T1, p_alasan: "uji hapus promo" } as never) : TR.pulihkanTransaksi(k, { p_id: T1 }))] as const;
    };
    const pakai = {
      pg: `${pgIsi};\nset session_replication_role = replica; update promo_internal.pesanan set status = 'pakai' where id = '${R3}'; set session_replication_role = origin`,
      my: async (c: PoolConnection) => { await myIsi(c); await c.query("UPDATE promo_internal__pesanan SET status = 'pakai' WHERE id = ?", [R3]); },
    };
    await banding("hapus trx promo", "owner", ...pulih("void"), pakai);
    const dihapus = (kuotaPenuh: boolean) => ({
      pg: `${pgIsi};\nset session_replication_role = replica; update transaksi set status = 'dihapus', status_sebelum = 'lunas' where id = '${T1}'${kuotaPenuh ? `; update promo_internal.promo set kuota = 2 where id = '${PA}'` : ""}; set session_replication_role = origin`,
      my: async (c: PoolConnection) => { await myIsi(c); await c.query("UPDATE transaksi SET status = 'dihapus', status_sebelum = 'lunas' WHERE id = ?", [T1]); if (kuotaPenuh) await c.query("UPDATE promo_internal__promo SET kuota = 2 WHERE id = ?", [PA]); },
    });
    await banding("pulih trx promo", "owner", ...pulih("pulih"), dihapus(false));
    await banding("pulih trx promo kuota habis", "owner", ...pulih("pulih"), dihapus(true));
  });
});
