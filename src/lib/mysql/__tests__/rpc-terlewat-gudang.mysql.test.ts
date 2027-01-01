// Uji pembanding RPC gudang & subsidi yang terlewat: kirim/periksa/terima/batal/selisih kiriman, harga jual, pemeriksa,
// invoice, telepon, outlet dokumen, biaya, editor dokumen, opname, pembayaran subsidi.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000012${String(n).padStart(2, "0")}`;
const B1 = "16ff1f21-beb6-4326-9e25-3879823e24dd", B3 = "47aa9243-c155-4674-8769-5f76de4c6b4a";
const K1 = ID(1), I1 = ID(2), I2 = ID(3);

function fixture(sql: string[]) {
  const my = (s: string) => s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/storage\.objects/g, "storage__objects").replace(/promo_internal\./g, "promo_internal__").replace(/\+00'/g, "'");
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql.map(my)) await c.query(s); },
  };
}

d("RPC terlewat: gudang & subsidi (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;
  const stokGudang = [`insert into stok(id, mode, outlet_id, bahan_id, jumlah, updated_at) values ('${ID(90)}', 'asli', null, '${B1}', 10000, '2026-12-30 01:00:00+00'), ('${ID(91)}', 'asli', null, '${B3}', 5.5, '2026-12-30 01:00:00+00')`];
  const kiriman = (status: string, pem = "belum", extra: string[] = []) => [
    ...stokGudang,
    `insert into kiriman(id, mode, nomor, outlet_id, tanggal, status, pemeriksaan_status, total) values ('${K1}', 'asli', 'KRM-UJI-1', '${u.o1}', '2026-12-30', '${status}', '${pem}', 0)`,
    `insert into item_kiriman(id, kiriman_id, bahan_id, nama, satuan, konversi, qty, harga) values ('${I1}', '${K1}', '${B1}', 'Bahan 1', 'pak', 1000, 2, 15000), ('${I2}', '${K1}', '${B3}', 'Bahan 3', 'pcs', 1, 1.5, 2001)`,
    ...extra];

  it("kirim, periksa, terima, batal, selisih kiriman", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const kr = (siapa: string) => [siapa, ...rpc("kirim_kiriman", { p_id: K1 }, { p_id: "uuid" })] as const;
    await banding("kirim", ...kr("gudang"), { ...fixture(kiriman("draft")), harusOk: true });
    await banding("kirim stok kurang", ...kr("gudang"), fixture(kiriman("draft").slice(1)));
    await banding("kirim bukan draft", ...kr("gudang"), fixture(kiriman("dikirim")));
    await banding("kirim kasir", ...kr("kasir1"), fixture(kiriman("draft")));
    const foto = `kiriman/${o1}/${id.spv}/rusak.jpg`;
    const fxD = fixture(kiriman("dikirim", "belum", [`insert into storage.objects(bucket_id, name, created_at) values ('operasional-bukti', '${foto}', '2026-12-31 01:00:00+00')`]));
    const pk = (items: unknown, cat: string | null, f: string | null, siapa = "spv") => [siapa, ...rpc("periksa_kiriman", { p_id: K1, p_client: ID(10), p_items: items, p_catatan: cat, p_foto: f }, { p_id: "uuid", p_client: "uuid" })] as const;
    const lengkap = [{ id: I1, baik: 2, rusak: 0, salah: 0 }, { id: I2, baik: 1.5, rusak: 0, salah: 0 }];
    await banding("periksa lengkap", ...pk(lengkap, null, null), { ...fxD, harusOk: true, hasil: samarId });
    await banding("periksa selisih", ...pk([{ id: I1, baik: 1.25, rusak: 0.5, salah: 0 }, { id: I2, baik: 1, rusak: 0, salah: 0 }], "ada yang pecah", foto), { ...fxD, harusOk: true, hasil: samarId });
    await banding("periksa rusak tanpa foto", ...pk([{ id: I1, baik: 1, rusak: 1, salah: 0 }, { id: I2, baik: 1.5, rusak: 0, salah: 0 }], "pecah", null), fxD);
    await banding("periksa kurang tanpa catatan", ...pk([{ id: I1, baik: 1, rusak: 0, salah: 0 }, { id: I2, baik: 1.5, rusak: 0, salah: 0 }], null, null), fxD);
    await banding("periksa melebihi", ...pk([{ id: I1, baik: 3, rusak: 0, salah: 0 }, { id: I2, baik: 1.5, rusak: 0, salah: 0 }], null, null), fxD);
    await banding("periksa item kurang", ...pk([{ id: I1, baik: 2, rusak: 0, salah: 0 }], null, null), fxD);
    await banding("periksa item berulang", ...pk([{ id: I1, baik: 1, rusak: 0, salah: 0 }, { id: I1, baik: 1, rusak: 0, salah: 0 }], null, null), fxD);
    await banding("periksa negatif", ...pk([{ id: I1, baik: -1, rusak: 0, salah: 0 }, { id: I2, baik: 1.5, rusak: 0, salah: 0 }], "x y z", null), fxD);
    await banding("periksa outlet lain", ...pk(lengkap, null, null, "kasir2"), fxD);
    await banding("periksa draft", ...pk(lengkap, null, null), fixture(kiriman("draft")));
    const tk = (items: unknown) => ["spv", ...rpc("terima_kiriman", { p_id: K1, p_items: items, p_penerima: "SPV" }, { p_id: "uuid" })] as const;
    await banding("terima formulir lama", ...tk([{ id: I1, qty_diterima: 2 }, { id: I2, qty_diterima: 1.5 }]), { ...fxD, harusOk: true });
    await banding("terima formulir lama kosong", ...tk([]), fxD);
    const bk = (siapa = "gudang") => [siapa, ...rpc("batal_kiriman", { p_id: K1 }, { p_id: "uuid" })] as const;
    await banding("batal dikirim", ...bk(), { ...fxD, harusOk: true });
    await banding("batal draft", ...bk("owner"), { ...fixture(kiriman("draft")), harusOk: true });
    await banding("batal sudah diperiksa", ...bk(), fixture(kiriman("dikirim", "selisih", [`insert into penerimaan_kiriman(id, client_id, kiriman_id, outlet_id, penerima_id, penerima_nama, items) values ('${ID(20)}', '${ID(21)}', '${K1}', '${o1}', '${id.spv}', 'SPV', '[]')`])));
    await banding("batal spv", ...bk("spv"), fxD);
    const selisih = fixture(kiriman("dikirim", "selisih", [
      `update item_kiriman set qty_diterima = 1.25 where id = '${I1}'`, `update item_kiriman set qty_diterima = 1 where id = '${I2}'`,
      `insert into penerimaan_kiriman(id, client_id, kiriman_id, outlet_id, penerima_id, penerima_nama, items) values ('${ID(20)}', '${ID(21)}', '${K1}', '${o1}', '${id.spv}', 'SPV', '[{"id": "${I1}", "baik": 1.25, "rusak": 0.5, "salah": 0}, {"id": "${I2}", "baik": 1, "rusak": 0, "salah": 0.5}]')`]));
    const ss = (t: string, retur: unknown, cat: string, siapa = "gudang") => [siapa, ...rpc("selesaikan_selisih_kiriman", { p_id: K1, p_tindakan: t, p_retur: retur, p_catatan: cat }, { p_id: "uuid" })] as const;
    await banding("selisih susulan + retur", ...ss("susulan", [{ id: I1, qty: 0.5 }], "kirim ulang"), { ...selisih, harusOk: true, hasil: samarId });
    await banding("selisih koreksi", ...ss("koreksi", [], "terima apa adanya"), { ...selisih, harusOk: true });
    await banding("selisih retur melebihi", ...ss("koreksi", [{ id: I1, qty: 1 }], "retur"), selisih);
    await banding("selisih retur item salah", ...ss("koreksi", [{ id: I2, qty: 0.5 }], "retur"), selisih);
    await banding("selisih tindakan salah", ...ss("hapus", [], "retur"), selisih);
    await banding("selisih tidak ada", ...ss("koreksi", [], "retur"), fixture(kiriman("dikirim")));
  });

  it("harga, pemeriksa, invoice, telepon, outlet, biaya", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const hj = (h: number | null, lama: number | null, siapa = "gudang") => [siapa, ...rpc("atur_harga_jual_gudang", { p_bahan: B1, p_harga: h, p_lama: lama }, { p_bahan: "uuid", p_harga: "bigint", p_lama: "bigint" })] as const;
    await banding("harga jual", ...hj(25000, null), { harusOk: true });
    await banding("harga jual basi", ...hj(25000, 1), {});
    await banding("harga jual negatif", ...hj(-1, null), {});
    await banding("harga jual finance", ...hj(1, null, "finance"), {});
    const pm = (nm: string, fx = fixture(kiriman("draft"))) => ["gudang", ...rpc("atur_pemeriksa_kiriman", { p_id: K1, p_nama: nm }, { p_id: "uuid" }), fx] as const;
    await banding("pemeriksa", ...pm("  Budi Gudang "));
    await banding("pemeriksa pendek", ...pm("B"));
    await banding("pemeriksa sudah kirim", ...pm("Budi", fixture(kiriman("dikirim"))));
    const selesai = fixture(kiriman("diterima", "selesai", [`update item_kiriman set qty_diterima = qty where kiriman_id = '${K1}'`]));
    const iv = (n: number, ket: string | null, v: number, fx = selesai) => ["owner", ...rpc("atur_penyesuaian_invoice", { p_id: K1, p_nilai: n, p_keterangan: ket, p_versi: v }, { p_id: "uuid", p_nilai: "bigint", p_versi: "int" }), fx] as const;
    await banding("invoice baru", ...iv(-5000, "potongan ongkir", 0));
    await banding("invoice ubah", ...iv(2500, "biaya kirim", 1, fixture(kiriman("diterima", "selesai", [`update item_kiriman set qty_diterima = qty where kiriman_id = '${K1}'`, `insert into invoice_penyesuaian_gudang(kiriman_id, nilai, keterangan, versi) values ('${K1}', 1, 'lama', 1)`]))));
    await banding("invoice versi basi", ...iv(0, null, 3));
    await banding("invoice negatif", ...iv(-999999, "potongan besar", 0));
    await banding("invoice tanpa alasan", ...iv(100, " ", 0));
    await banding("invoice belum selesai", ...iv(0, null, 0, fixture(kiriman("dikirim"))));
    const tl = (n: string, v: number, siapa = "gudang") => [siapa, ...rpc("atur_telepon_gudang", { p_nomor: n, p_versi: v }, { p_versi: "int" })] as const;
    await banding("telepon", ...tl(" 0812-3456-789 ", 0), { harusOk: true });
    await banding("telepon basi", ...tl("0812-3456-789", 5), {});
    await banding("telepon pendek", ...tl("0812", 0), {});
    const od = (p: Record<string, unknown>, siapa = "gudang") => [siapa, ...rpc("outlet_dokumen_gudang", { p })] as const;
    await banding("outlet baru", ...od({ nama: "  Ruma Cabang Uji ", alamat: "Jl. Uji", telepon: "0812" }), { harusOk: true, hasil: samarId });
    await banding("outlet ubah", ...od({ id: o1, versi: 0, nama: "Ruma Kopiaksa", alamat: " Jl. Baru ", telepon: null }), {});
    await banding("outlet nama dipakai", ...od({ nama: "ruma outlet 2" }), {});
    await banding("outlet nama pendek", ...od({ nama: "R" }), {});
    const bg = (p: Record<string, unknown>) => ["gudang", ...rpc("proses_biaya_gudang", { p })] as const;
    await banding("biaya baru", ...bg({ request_id: ID(30), tanggal: "2026-12-30", jumlah: 75000, keterangan: "  sewa troli ", outlet_id: o1 }), { harusOk: true, hasil: samarId });
    const fxB = fixture([`insert into biaya_gudang(id, request_id, tanggal, jumlah, keterangan, outlet_id, dibuat_oleh) values ('${ID(31)}', '${ID(30)}', '2026-12-30', 75000, 'sewa troli', '${o1}', '${u.id.gudang}')`]);
    await banding("biaya ulang", ...bg({ request_id: ID(30), tanggal: "2026-12-30", jumlah: 75000, keterangan: "sewa troli", outlet_id: o1 }), { ...fxB, harusOk: true });
    await banding("biaya ulang beda", ...bg({ request_id: ID(30), tanggal: "2026-12-30", jumlah: 1, keterangan: "sewa troli", outlet_id: o1 }), fxB);
    await banding("biaya batal", ...bg({ aksi: "batal", id: ID(31), alasan: "salah input" }), { ...fxB, harusOk: true });
    await banding("biaya batal tanpa alasan", ...bg({ aksi: "batal", id: ID(31), alasan: "" }), fxB);
    await banding("biaya nol", ...bg({ request_id: ID(32), tanggal: "2026-12-30", jumlah: 0, keterangan: "xyz" }), {});
  });

  it("editor dokumen, opname, subsidi", { timeout: T }, async () => {
    const { banding, id, o2 } = u;
    const ed = (p: Record<string, unknown>, fx: object = fixture(kiriman("draft"))) => ["gudang", ...rpc("editor_dokumen_gudang", { p: { id: K1, telepon_gudang: "0812-0000-111", tagih_mode: "sama", ...p } }), fx] as const;
    await banding("dokumen simpan invoice", ...ed({ aksi: "simpan", jenis: "invoice", versi: 0, catatan: "bayar 7 hari", jatuh_tempo: "2027-01-07", baris: { [I1]: { diskon: 1000, pajak: 0 } } }, { ...fixture(kiriman("draft")), harusOk: true }));
    await banding("dokumen terbit surat jalan", ...ed({ aksi: "terbit", jenis: "surat-jalan", versi: 0, tagih_mode: "outlet", tagih_outlet: o2 }, { ...fixture(kiriman("draft")), harusOk: true }));
    await banding("dokumen manual", ...ed({ aksi: "simpan", jenis: "invoice", versi: 0, tagih_mode: "manual", tagih: { nama: " PT Mitra ", alamat: "Jl. A", telepon: "021" } }, { ...fixture(kiriman("draft")), harusOk: true }));
    await banding("dokumen diskon pecahan", ...ed({ aksi: "simpan", jenis: "invoice", versi: 0, baris: { [I1]: { diskon: 10.5 } } }));
    await banding("dokumen pajak surat jalan", ...ed({ aksi: "simpan", jenis: "surat-jalan", versi: 0, baris: { [I1]: { pajak: 10 } } }));
    await banding("dokumen baris asing", ...ed({ aksi: "simpan", jenis: "invoice", versi: 0, baris: { [ID(99)]: {} } }));
    await banding("dokumen versi basi", ...ed({ aksi: "simpan", jenis: "invoice", versi: 2 }));
    await banding("dokumen jatuh tempo mundur", ...ed({ aksi: "simpan", jenis: "invoice", versi: 0, jatuh_tempo: "2026-01-01" }));
    await banding("dokumen aksi salah", ...ed({ aksi: "hapus", jenis: "invoice", versi: 0 }));
    const fxArsip = fixture([...kiriman("draft"), `insert into dokumen_kiriman_gudang(kiriman_id, jenis, isi, versi) values ('${K1}', 'invoice', '{"catatan": "lama"}', 1)`]);
    await banding("dokumen arsip", ...ed({ aksi: "arsip", jenis: "invoice", versi: 1 }, fxArsip));
    const op = (p: Record<string, unknown>, fx: object = {}) => ["gudang", ...rpc("proses_opname_gudang", { p }), fx] as const;
    const fxStok = fixture(stokGudang);
    await banding("opname buat", ...op({ aksi: "buat", request_id: ID(40), tanggal: "2026-12-31" }, { ...fxStok, harusOk: true, hasil: samarId }));
    await banding("opname tanggal depan", ...op({ aksi: "buat", request_id: ID(40), tanggal: "2027-12-31" }));
    const draft = fixture([...stokGudang, `insert into opname_gudang(id, request_id, tanggal, status, versi, catatan, dibuat_oleh, nama_petugas) values ('${ID(41)}', '${ID(42)}', '2026-12-31', 'draft', 0, '', '${id.gudang}', 'Gudang')`,
      `insert into item_opname_gudang(opname_id, bahan_id, nama, satuan, sistem, stok_at, fisik, alasan) values ('${ID(41)}', '${B1}', 'Bahan 1', 'g', 10000, '2026-12-30 01:00:00+00', null, ''), ('${ID(41)}', '${B3}', 'Bahan 3', 'pcs', 5.5, '2026-12-30 01:00:00+00', 5, 'susut')`]);
    await banding("opname simpan", ...op({ aksi: "simpan", id: ID(41), versi: 0, catatan: "hitung pagi", items: [{ bahan_id: B1, fisik: 9950.5, alasan: "tumpah" }] }, { ...draft, harusOk: true }));
    await banding("opname simpan negatif", ...op({ aksi: "simpan", id: ID(41), versi: 0, items: [{ bahan_id: B1, fisik: -1 }] }, draft));
    await banding("opname simpan bahan asing", ...op({ aksi: "simpan", id: ID(41), versi: 0, items: [{ bahan_id: ID(98), fisik: 1 }] }, draft));
    await banding("opname final", ...op({ aksi: "final", id: ID(41), versi: 0 }, { ...draft, harusOk: true }));
    await banding("opname final basi", ...op({ aksi: "final", id: ID(41), versi: 1 }, draft));
    await banding("opname batal", ...op({ aksi: "batal", id: ID(41), versi: 0 }, { ...draft, harusOk: true }));
    await banding("opname final stok bergerak", ...op({ aksi: "final", id: ID(41), versi: 0 }, fixture([...draft.pg.split(";\n").slice(1, -1), `update stok set jumlah = 5.25 where id = '${ID(91)}'`])));
    const TG = "46189f74-21f4-4195-b3b7-fc56c8c1fb6d";
    const versiTg = Number((await u.p.query("SELECT versi FROM promo_internal__tagihan WHERE id = ?", [TG]) as unknown as [{ versi: number }[]])[0][0].versi);
    const bukti = `${id.finance}/bukti-uji.jpg`;
    const fxBukti = fixture([`insert into storage.objects(bucket_id, name, created_at) values ('subsidi-bukti', '${bukti}', '2026-12-31 01:00:00+00')`, `update transaksi set status = 'lunas' where id = '000b3c37-bdea-49c8-be95-6dc7e5a4f5cb'`]);
    const by = (p: Record<string, unknown>, fx: object = fxBukti) => ["finance", ...rpc("bayar_tagihan_subsidi", { p: { id: TG, versi: versiTg, request_id: ID(50), tanggal: "2026-12-31", jumlah: 1000, bukti, catatan: "transfer marketing", ...p } }), fx] as const;
    await banding("bayar subsidi", ...by({}, { ...fxBukti, harusOk: true }));
    await banding("bayar melebihi", ...by({ jumlah: 1001 }));
    await banding("bayar tanpa bukti", ...by({}, {}));
    await banding("bayar versi basi", ...by({ versi: versiTg + 9 }));
    await banding("bayar pengembalian", ...by({ jumlah: -1 }));
    const et = (p: Record<string, unknown>, siapa = "finance", fx: object = fxBukti) => [siapa, ...rpc("edit_tagihan_subsidi", { p: { id: TG, versi: versiTg, nama: " Marketing Pusat ", nominal: 1500, alasan: "revisi tagihan", ...p } }), fx] as const;
    await banding("edit tagihan", ...et({}, "finance", { ...fxBukti, harusOk: true }));
    await banding("edit tagihan kasir", ...et({}, "kasir1"));
    await banding("edit tagihan alasan pendek", ...et({ alasan: "ab" }));
    const fxLunas = fixture([...fxBukti.pg.split(";\n").slice(1, -1), `insert into promo_internal.pelunasan(id, tagihan_id, tanggal, jumlah, bukti, catatan, oleh) values ('${ID(51)}', '${TG}', '2026-12-30', 600, '${bukti}', 'lama', '${id.finance}')`]);
    await banding("edit di bawah bayar", ...et({ nominal: 500 }, "finance", fxLunas));
    const bb = (al: string, v = versiTg, fx: object = fxLunas) => ["finance", ...rpc("batal_bayar_subsidi", { p: { id: ID(51), versi: v, alasan: al } }), fx] as const;
    await banding("batal bayar", ...bb("salah nominal", versiTg, { ...fxLunas, harusOk: true }));
    await banding("batal bayar alasan pendek", ...bb("ab"));
    await banding("batal bayar basi", ...bb("salah nominal", versiTg + 1));
  });
});
