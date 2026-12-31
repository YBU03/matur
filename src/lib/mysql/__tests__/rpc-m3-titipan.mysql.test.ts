// Uji pembanding M3a: RPC titipan (baca rekap/stok/pergerakan; tulis barang/isi/jadikan/keluarkan/HPP/produk keluar).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec", M2 = "e1d7a4d1-bfd8-4ff7-860b-a2bafd3f29ab", M5 = "8b45deea-ad77-441a-a93c-769ec5df826c";
const M8 = "01c84b77-d943-42d7-966c-c565a7a8ace3", M12 = "1f1a0875-ada5-4e2f-8698-798963821e8b";
const B_NY = "09b86aec-f6e7-4368-af07-b9326f98194a", B_NUG = "0f4d3e9d-432d-427c-b6e8-d5b2060aa1cf", B_FF = "44e53cd6-f071-4f23-b473-5e475df9ca69";
const B_STR = "5810650b-cdc5-4a52-921c-87b26e8be7c4", B_SOS = "f7e0b1f3-7671-48bd-ab29-f9a41cdcd030";
const PROD = "1ea0df6d-bb0f-4095-a577-cff1278a8fa1", PROD_HAPUS = "019c91e5-57c2-40df-a7e9-9831b0a52cb3", PK = "1a2cf7b5-8ffc-41d8-8d4d-e8afef30a944", BAHAN = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e";

/** Pernyataan fixture yang sama di PG & MySQL (UPDATE/INSERT sederhana, tanpa trigger). */
function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/\btrue\b/g, "1").replace(/\bfalse\b/g, "0")); },
  };
}
const DASAR = [
  `update menu set titipan = true, harga_titip = 9000, produsen = 'Bu Ani' where id = '${M8}'`,
  `update menu set titipan = true, harga_titip = 12000, produsen = 'Bu Ani' where id = '${M12}'`,
  `update menu set titipan = true, harga_titip = 5000, produsen = null where id = '${M2}'`,
];

// ORDER BY tanggal saja: urutan barang pada tanggal sama tidak ditentukan di PostgreSQL
const urutHari = (h: unknown) => { const x = h as { hari?: { tanggal: string; barang_id: string }[] } | null;
  return x?.hari ? { ...x, hari: [...x.hari].sort((a, b) => (a.tanggal + a.barang_id < b.tanggal + b.barang_id ? -1 : 1)) } : h; };

d("M3a: titipan (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, pgArgs: string) => [`select ${nama}(${pgArgs})`, (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("baca titipan", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture(DASAR);
    for (const [siapa, o] of [["owner", o1], ["spv", o2], ["kasir1", o1], ["kasir1", o2], ["mitra", o1], [null, o1]] as const) {
      await banding(`stok_titipan ${siapa}`, siapa, ...rpc("stok_titipan", { p_outlet: o }, `'${o}'`), fx);
      await banding(`rekap_titipan ${siapa}`, siapa, ...rpc("rekap_titipan", { p_outlet: o, p_periode: "2026-12-15" }, `'${o}', '2026-12-15'`), fx);
      for (const [aw, ak] of [["2026-12-01", "2026-12-31"], ["2026-12-28", "2026-12-30"], ["2026-12-30", "2026-12-01"], ["2025-01-01", "2026-12-31"], [null, "2026-12-31"]]) {
        const pa = `${aw ? `'${aw}'` : "null"}, '${ak}'`;
        await banding(`rekap_titipan_barang ${siapa} ${aw}`, siapa, ...rpc("rekap_titipan_barang", { p_outlet: o, p_awal: aw, p_akhir: ak }, `'${o}', ${pa}`), fx);
        await banding(`rekap_titipan_rentang ${siapa} ${aw}`, siapa, ...rpc("rekap_titipan_rentang", { p_outlet: o, p_awal: aw, p_akhir: ak }, `'${o}', ${pa}`), fx);
        await banding(`pergerakan ${siapa} ${aw}`, siapa, ...rpc("pergerakan_titipan_harian", { p_outlet: o, p_awal: aw, p_akhir: ak }, `'${o}', ${pa}`), { ...fx, hasil: urutHari });
      }
    }
    await banding("stok_titipan simulasi", "owner", ...rpc("stok_titipan", { p_outlet: o1, p_mode: "simulasi" }, `'${o1}', 'simulasi'`), fx);
  });

  it("tulis barang & isi titipan", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([...DASAR, `insert into isi_titipan(menu_id, barang_id, qty) values ('${M2}', '${B_STR}', 2)`]);
    const sb = (p: unknown) => rpc("simpan_barang_titipan", { p }, lit(p));
    const ok = { ...fx, harusOk: true, hasil: samarId };
    await banding("barang baru", "owner", ...sb({ nama: "  Donat Gula  ", harga: "3500", kelompok: "dessert", satuan: " pcs ", produsen: " Pak Budi ", keterangan: "isi 1" }), ok);
    await banding("barang baru urutan/aktif", "gudang", ...sb({ nama: "Roti", harga: 0, urutan: 7, aktif: false, produsen_id: PROD }), ok);
    await banding("barang edit", "hrd", ...sb({ id: B_NY, nama: "New York Cheesecake", harga: 15000, satuan: "" }), ok);
    await banding("barang edit isi", "finance", ...sb({ id: B_STR, nama: "Strawberry Crumble", harga: "13000.5", kelompok: "", aktif: "false" }), ok);
    await banding("barang duplikat", "owner", ...sb({ nama: "nugget", harga: 1 }), fx);
    await banding("barang nama pendek", "owner", ...sb({ nama: " A ", harga: 1 }), fx);
    await banding("barang harga kosong", "owner", ...sb({ nama: "Baru", harga: -1 }), fx);
    await banding("barang harga salah", "owner", ...sb({ nama: "Baru", harga: "abc" }), fx);
    await banding("barang tidak ada", "owner", ...sb({ id: "0d000000-0000-4000-8000-0000000003f1", nama: "Baru", harga: 1 }), fx);
    await banding("barang kasir", "kasir1", ...sb({ nama: "Baru", harga: 1 }), fx);

    const hb = (id: string) => rpc("hapus_barang_titipan", { p_id: id }, `'${id}'`);
    await banding("hapus punya setoran", "owner", ...hb(B_FF), { ...fx, harusOk: true });
    await banding("hapus dengan isi", "owner", ...hb(B_STR), { ...fx, harusOk: true });
    await banding("hapus tidak ada", "owner", ...hb("0d000000-0000-4000-8000-0000000003f1"), fx);
    await banding("hapus spv", "spv", ...hb(B_SOS), fx);

    const si = (m: string, isi: unknown) => rpc("simpan_isi_titipan", { p_menu: m, p_isi: isi }, `'${m}', ${lit(isi)}`);
    await banding("isi gabung", "owner", ...si(M8, [{ barang_id: B_NY, qty: 1 }, { barang_id: B_NUG, qty: "2.5" }, { barang_id: B_NY, qty: 1 }]), { ...fx, harusOk: true });
    await banding("isi kosong", "owner", ...si(M8, []), fx);
    await banding("isi qty 0", "owner", ...si(M8, [{ barang_id: B_NY, qty: 0 }]), fx);
    await banding("isi bukan array", "owner", ...si(M8, { a: 1 }), fx);
    await banding("isi bukan titipan", "owner", ...si(M1, [{ barang_id: B_NY, qty: 1 }]), fx);
    await banding("isi kasir", "kasir1", ...si(M8, [{ barang_id: B_NY, qty: 1 }]), fx);
  });

  it("jadikan / keluarkan / HPP titipan", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([...DASAR, `update barang_titipan set nama = 'menu 1' where id = '${B_SOS}'`,
      `insert into isi_titipan(menu_id, barang_id, qty) values ('${M12}', '${B_STR}', 1)`,
      `update resep set deleted_at = '2026-12-20 01:00:00' where menu_id = '${M8}'`,
      `update isi_titipan set qty = 1 where menu_id = '${M8}'`]);
    const jt = (a: Record<string, unknown>, pg: string) => rpc("jadikan_titipan", a, pg);
    const abaikan = ["log_aktivitas.nilai_lama.resep[]"];
    await banding("jadikan baru", "owner", ...jt({ p_menu: M5, p_harga: 4500, p_produsen: PROD, p_kelompok: "dessert", p_satuan: " slice " }, `'${M5}', 4500, '${PROD}', 'dessert', ' slice '`), { ...fx, harusOk: true, abaikan, hasil: samarId });
    await banding("jadikan default", "hrd", ...jt({ p_menu: M1, p_harga: 2000 }, `'${M1}', 2000`), { ...fx, harusOk: true, abaikan, hasil: samarId });
    await banding("jadikan sudah", "owner", ...jt({ p_menu: M8, p_harga: 1 }, `'${M8}', 1`), fx);
    await banding("jadikan harga", "owner", ...jt({ p_menu: M5, p_harga: -1 }, `'${M5}', -1`), fx);
    await banding("jadikan kelompok", "owner", ...jt({ p_menu: M5, p_harga: 1, p_kelompok: null }, `'${M5}', 1, null, null`), fx);
    await banding("jadikan satuan", "owner", ...jt({ p_menu: M5, p_harga: 1, p_satuan: "   " }, `'${M5}', 1, null, 'snack', '   '`), fx);
    await banding("jadikan produsen", "owner", ...jt({ p_menu: M5, p_harga: 1, p_produsen: PROD_HAPUS }, `'${M5}', 1, '${PROD_HAPUS}'`), fx);
    await banding("jadikan kasir", "kasir1", ...jt({ p_menu: M5, p_harga: 1 }, `'${M5}', 1`), fx);

    const kt = (m: string, arsip?: boolean) => rpc("keluarkan_titipan", arsip === undefined ? { p_menu: m } : { p_menu: m, p_arsip_menu: arsip }, arsip === undefined ? `'${m}'` : `'${m}', ${arsip}`);
    await banding("keluarkan pulih resep", "owner", ...kt(M8, true), { ...fx, harusOk: true });
    await banding("keluarkan hapus barang", "gudang", ...kt(M12), { ...fx, harusOk: true, abaikan: ["log_aktivitas.nilai_lama.isi[]"] });
    await banding("keluarkan bukan titipan", "owner", ...kt(M1), fx);
    await banding("keluarkan kasir", "kasir1", ...kt(M8), fx);

    const eh = (m: string, s: unknown, v: unknown) => rpc("edit_hpp_titipan", { uid: m, sebelum: s, nilai: v }, `'${m}', ${s ?? "null"}, ${v ?? "null"}`);
    await banding("hpp satu barang", "finance", ...eh(M8, 9000, 9500), { ...fx, harusOk: true });
    await banding("hpp tanpa isi", "owner", ...eh(M2, 5000, 0), { ...fx, harusOk: true });
    await banding("hpp berubah", "owner", ...eh(M8, 1, 9500), fx);
    await banding("hpp pecahan", "owner", ...eh(M8, 9000, 9.5), fx);
    await banding("hpp beberapa barang", "owner", ...eh(M12, 12000, 1), fx);
    await banding("hpp bukan titipan", "owner", ...eh(M1, 0, 1), fx);
    await banding("hpp kasir", "kasir1", ...eh(M8, 9000, 1), fx);
  });

  it("produk keluar", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture([...DASAR, `insert into mutasi_stok(id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan, created_at) values ('0d000000-0000-4000-8000-0000000003e1', 'asli', '${o1}', '${BAHAN}', -16.75, 'marketing', '${PK}', 'x', '2026-12-12 01:00:00'), ('0d000000-0000-4000-8000-0000000003e2', 'asli', '${o1}', '${BAHAN}', -1.25, 'marketing', '${PK}', 'x', '2026-12-12 01:00:00')`]);
    const cp = (p: unknown) => rpc("catat_produk_keluar", { p }, lit(p));
    const ok = { ...fx, harusOk: true, hasil: samarId };
    await banding("produk keluar kasir", "kasir1", ...cp({ outlet_id: o1, items: [{ menu_id: M1, qty: 2 }, { menu_id: M8, qty: "3" }, { menu_id: M2, qty: 0 }], penerima: " Selebgram ", catatan: " endorse ", tanggal: "2026-12-29" }), ok);
    await banding("produk keluar owner", "owner", ...cp({ outlet_id: o2, jenis: "sampel", items: [{ menu_id: M2 }] }), ok);
    await banding("produk keluar kosong", "kasir1", ...cp({ outlet_id: o1, items: [] }), fx);
    await banding("produk keluar qty pecahan", "kasir1", ...cp({ outlet_id: o1, items: [{ menu_id: M1, qty: 1.5 }] }), fx);
    await banding("produk keluar menu salah", "kasir1", ...cp({ outlet_id: o1, items: [{ menu_id: "0d000000-0000-4000-8000-0000000003f1", qty: 1 }] }), fx);
    await banding("produk keluar outlet lain", "kasir1", ...cp({ outlet_id: o2, items: [{ menu_id: M1, qty: 1 }] }), fx);
    const hp = (id: string) => rpc("hapus_produk_keluar", { p_id: id }, `'${id}'`);
    await banding("hapus produk keluar spv", "spv", ...hp(PK), { ...fx, harusOk: true });
    await banding("hapus produk keluar finance", "finance", ...hp("26fe996c-75d6-4933-a48a-a9000b0d6721"), { ...fx, harusOk: true });
    await banding("hapus produk keluar kasir", "kasir1", ...hp(PK), fx);
    await banding("hapus produk keluar tidak ada", "owner", ...hp("0d000000-0000-4000-8000-0000000003f1"), fx);
  });
});
