// Uji pembanding RPC terlewat (ditemukan saat aplikasi disambungkan): pengeluaran laci/pusat, belanja bahan,
// setoran omzet, verifikasi setoran, koreksi rekonsiliasi, kasbon, panel akses POS.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000010${String(n).padStart(2, "0")}`;
const BAHAN_BAKU = "de8862b7-41d7-4df7-ba18-3657188431f5", ADMIN_TF = "9cb778c6-52a4-454b-b995-a7061c89a9f1";
const B1 = "16ff1f21-beb6-4326-9e25-3879823e24dd", B3 = "47aa9243-c155-4674-8769-5f76de4c6b4a";

function fixture(sql: string[], pgSaja: string[] = [], mySaja: string[] = []) {
  const my = (s: string) => s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/storage\.objects/g, "storage__objects").replace(/\+00'/g, "'");
  return {
    pg: ["set session_replication_role = replica", ...sql, ...pgSaja, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of [...sql.map(my), ...mySaja]) await c.query(s); },
  };
}

d("RPC terlewat: kas/setoran POS (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;
  const ok = { harusOk: true, hasil: samarId };
  const anyId = { hasil: samarId };

  it("catat_pengeluaran_pos & catat_belanja_bahan", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const p = (x: Record<string, unknown>) => rpc("catat_pengeluaran_pos", { p: { outlet_id: o1, request_id: ID(1), kategori_id: ADMIN_TF, jumlah: 15000, sumber: "pusat", keterangan: "  ongkir  ", ...x } });
    await banding("pusat spv", "spv", ...p({}), ok);
    await banding("laci spv otomatis sesi", "spv", ...p({ sumber: "laci" }), ok);
    await banding("laci barista", "barista1", ...p({ sumber: "laci", jumlah: 2000 }), ok);
    await banding("nominal nol", "spv", ...p({ jumlah: 0 }), {});
    await banding("nominal pecahan", "spv", ...p({ jumlah: 10.5 }), {});
    await banding("sumber salah", "spv", ...p({ sumber: "bank" }), {});
    await banding("tanpa request", "spv", ...p({ request_id: null }), {});
    await banding("kategori tak ada", "spv", ...p({ kategori_id: ID(99) }), {});
    await banding("hrd tidak boleh", "hrd", ...p({}), {});
    await banding("outlet lain kasir", "kasir1", ...p({ outlet_id: o2 }), {});
    await banding("laci tanggal lampau spv", "spv", ...p({ sumber: "laci", tanggal: "2026-12-30" }), {});
    const fxUlang = fixture([`insert into biaya_outlet(id, outlet_id, tanggal, kategori_id, jumlah, keterangan, sumber, dibuat_oleh, request_id) values ('${ID(2)}', '${o1}', '2026-12-31', '${ADMIN_TF}', 15000, 'ongkir', 'pusat', '${id.spv}', '${ID(1)}')`]);
    await banding("ulang sama → id lama", "spv", ...p({ tanggal: "2026-12-31" }), { ...fxUlang, harusOk: true });
    await banding("ulang beda isi", "spv", ...p({ tanggal: "2026-12-31", jumlah: 16000 }), fxUlang);
    const bb = (x: Record<string, unknown>) => rpc("catat_belanja_bahan", { p: { outlet_id: o1, request_id: ID(3), kategori_id: BAHAN_BAKU, jumlah: 50000, sumber: "pusat", items: [{ bahan_id: B1, qty: 2.5 }, { bahan_id: B3, qty: 1 }], ...x } });
    await banding("belanja bahan", "spv", ...bb({}), ok);
    await banding("belanja laci", "kasir1", ...bb({ sumber: "laci" }), ok);
    await banding("belanja kategori lain", "spv", ...bb({ kategori_id: ADMIN_TF }), {});
    await banding("belanja bahan berulang", "spv", ...bb({ items: [{ bahan_id: B1, qty: 1 }, { bahan_id: B1, qty: 2 }] }), {});
    await banding("belanja qty 4 desimal", "spv", ...bb({ items: [{ bahan_id: B1, qty: 1.2345 }] }), {});
    await banding("belanja tanpa item", "spv", ...bb({ items: [] }), {});
  });

  it("buat_setoran & verifikasi_setoran", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const bukti = `setoran/${o1}/${id.spv}/bukti.jpg`;
    const fxB = fixture([`insert into storage.objects(bucket_id, name, created_at) values ('operasional-bukti', '${bukti}', '2026-12-31 01:00:00+00')`]);
    const s = (x: Record<string, unknown>) => rpc("buat_setoran", { p: { outlet_id: o1, client_id: ID(10), cara: "transfer", waktu: "2026-12-31T10:00:00+07:00", tujuan: "BCA pusat", penanggung_jawab: "Budi S", bukti_path: bukti, catatan: "uji", rincian: [{ tanggal: "2026-12-01", jumlah: 500000 }, { tanggal: "2026-12-02", jumlah: 1000 }], ...x } });
    await banding("setoran transfer", "spv", ...s({}), { ...fxB, ...ok });
    await banding("setoran tunai tanpa pengambil", "spv", ...s({ cara: "tunai" }), fxB);
    await banding("setoran tunai", "spv", ...s({ cara: "tunai", pengambil: "Andi kurir" }), { ...fxB, ...ok });
    await banding("setoran tanpa bukti", "spv", ...s({}), {});
    await banding("setoran melebihi sisa", "spv", ...s({ rincian: [{ tanggal: "2026-12-01", jumlah: 999999999 }] }), fxB);
    await banding("setoran tanggal ganda", "spv", ...s({ rincian: [{ tanggal: "2026-12-01", jumlah: 1 }, { tanggal: "2026-12-01", jumlah: 1 }] }), fxB);
    await banding("setoran waktu masa depan", "spv", ...s({ waktu: "2027-06-01T00:00:00Z" }), fxB);
    await banding("setoran hrd", "hrd", ...s({}), fxB);
    await banding("setoran tujuan pendek", "spv", ...s({ tujuan: " a " }), fxB);
    const fxV = fixture([
      `insert into setoran_omzet(id, client_id, outlet_id, cara, waktu, penyetor_id, penyetor_nama, penanggung_jawab, tujuan, bukti_path, status) values ('${ID(11)}', '${ID(12)}', '${o1}', 'transfer', '2026-12-31 03:00:00+00', '${id.spv}', 'SPV', 'Budi', 'BCA', '${bukti}', 'menunggu')`,
      `insert into alokasi_setoran(setoran_id, tanggal, jumlah) values ('${ID(11)}', '2026-12-03', 1000)`,
    ]);
    const v = (setuju: boolean, al: string | null, siapa = "finance") => [siapa, ...rpc("verifikasi_setoran", { p_id: ID(11), p_setuju: setuju, p_alasan: al }, { p_id: "uuid" })] as const;
    await banding("verifikasi setuju", ...v(true, "cocok mutasi"), { ...fxV, harusOk: true });
    await banding("verifikasi tolak", ...v(false, "nominal beda"), { ...fxV, harusOk: true });
    await banding("verifikasi alasan kosong", ...v(true, "  "), fxV);
    await banding("verifikasi spv", ...v(true, "oke", "spv"), fxV);
    await banding("verifikasi tak ada", ...v(true, "oke"), {});
    const fxPengganti = fixture([
      `insert into pos_kas_keluar(id, sesi_id, jumlah, waktu, penyetor_id, catatan) values ('${ID(13)}', '39d37d34-9eb6-450b-8a07-929a3886c6ee', 501000, '2026-12-31 02:00:00+00', '${id.spv}', 'lama')`,
      `insert into setoran_omzet(id, client_id, outlet_id, cara, waktu, penyetor_id, penyetor_nama, penanggung_jawab, tujuan, bukti_path, status, perpindahan_id) values ('${ID(14)}', '${ID(15)}', '${o1}', 'transfer', '2026-12-31 03:00:00+00', '${id.spv}', 'SPV', 'Budi', 'BCA', '${bukti}', 'ditolak', '${ID(13)}')`,
      `insert into storage.objects(bucket_id, name, created_at) values ('operasional-bukti', '${bukti}', '2026-12-31 01:00:00+00')`,
    ]);
    await banding("setoran pengganti", "spv", ...s({ pengganti_id: ID(14) }), { ...fxPengganti, ...ok });
    await banding("setoran pengganti nominal beda", "spv", ...s({ pengganti_id: ID(14), rincian: [{ tanggal: "2026-12-01", jumlah: 1 }] }), fxPengganti);
  });

  it("koreksi_rekonsiliasi, catat_kasbon, panel_akses_pos_outlet", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const kr = (tgl: string | null, modal: number | null, kor: number | null, al: string | null, siapa = "finance") => [siapa, ...rpc("koreksi_rekonsiliasi", { p_outlet: o1, p_tanggal: tgl, p_modal: modal, p_koreksi: kor, p_alasan: al }, { p_outlet: "uuid", p_tanggal: "date", p_modal: "bigint", p_koreksi: "bigint" })] as const;
    await banding("koreksi baru", ...kr("2026-12-05", 200000, -5000, "selisih koin"), { harusOk: true });
    const fxK = fixture([`insert into rekonsiliasi_kas_harian(outlet_id, tanggal, modal_ditahan, koreksi, alasan, diubah_oleh) values ('${o1}', '2026-12-06', 100000, 0, 'awal', '${id.owner}'), ('${o1}', '2026-12-07', 7, 7, 'jangan berubah', '${id.owner}')`]);
    await banding("koreksi ubah (baris lain tetap)", ...kr("2026-12-06", 150000, 2500, "hitung ulang"), { ...fxK, harusOk: true });
    await banding("koreksi modal minus", ...kr("2026-12-05", -1, 0, "x y z"), {});
    await banding("koreksi masa depan", ...kr("2027-06-01", 0, 0, "x y z"), {});
    await banding("koreksi spv", ...kr("2026-12-05", 0, 0, "x y z", "spv"), {});
    const kb = (x: Partial<{ p_uid: string; p_tanggal: string; p_jumlah: number; p_cicilan: number; p_catatan: string; p_client: string | null }>, siapa = "hrd") => [siapa, ...rpc("catat_kasbon", { p_outlet: o1, p_uid: id.kasir1, p_tanggal: "2026-12-20", p_jumlah: 300000, p_cicilan: 100000, p_catatan: "keperluan keluarga", p_client: ID(20), ...x }, { p_outlet: "uuid", p_uid: "uuid", p_tanggal: "date", p_jumlah: "bigint", p_cicilan: "bigint", p_client: "uuid" })] as const;
    await banding("kasbon", ...kb({}), ok);
    await banding("kasbon cicilan > jumlah", ...kb({ p_cicilan: 400000 }), {});
    await banding("kasbon staf luar outlet", ...kb({ p_uid: id.kasir2 }), {});
    await banding("kasbon finance", ...kb({}, "finance"), {});
    await banding("kasbon client null", ...kb({ p_client: null }), {});
    const fxKb = fixture([`insert into kasbon_staf(id, outlet_id, pengguna_id, tanggal, jumlah, cicilan, catatan, dibuat_oleh, client_id) values ('${ID(21)}', '${o1}', '${id.kasir1}', '2026-12-19', 1, 1, 'lama', '${id.hrd}', '${ID(20)}')`]);
    await banding("kasbon ulang", ...kb({}), { ...fxKb, harusOk: true });
    const pn = () => rpc("panel_akses_pos_outlet", {});
    await banding("panel owner", "owner", `select panel_akses_pos_outlet()`, pn()[1], { harusOk: true });
    await banding("panel hrd", "hrd", `select panel_akses_pos_outlet()`, pn()[1], { harusOk: true });
    await banding("panel kasir", "kasir1", `select panel_akses_pos_outlet()`, pn()[1], {});
    void anyId;
  });
  it("setujui_jam_gaji, tolak_pengguna, tolak_staf", { timeout: T }, async () => {
    const { banding } = u;
    const sj = (slip: string, siapa: string) => [siapa, ...rpc("setujui_jam_gaji", { p_slip: slip }, { p_slip: "uuid" })] as const;
    await banding("setujui jam", ...sj("39c6c200-a6e5-478d-ba46-4a5d8e4a6bfe", "hrd"), { harusOk: true });
    await banding("setujui jam belum lengkap", ...sj("48660206-85e0-4a32-90a6-da094dcde844", "hrd"),
      fixture([`update slip_gaji set hitungan_jam = '{"belum_lengkap": 2}' where id = '48660206-85e0-4a32-90a6-da094dcde844'`]));
    await banding("setujui jam final", ...sj("990d723f-5598-4f20-958f-4406dc2350ea", "owner"), {});
    await banding("setujui jam finance", ...sj("39c6c200-a6e5-478d-ba46-4a5d8e4a6bfe", "finance"), {});
    const P = "b821becd-6920-4ebc-a9a1-320197bcefae";
    const tp = (siapa: string, uid = P) => [siapa, ...rpc("tolak_pengguna", { p_uid: uid }, { p_uid: "uuid" })] as const;
    await banding("tolak pengguna", ...tp("owner"), { harusOk: true });
    await banding("tolak pengguna aktif (diam)", ...tp("adminpusat", u.id.kasir1), { harusOk: true });
    await banding("tolak pengguna hrd", ...tp("hrd"), {});
    const ts = (siapa: string, fx = {}) => [siapa, ...rpc("tolak_staf", { p_uid: P }, { p_uid: "uuid" }), fx] as const;
    await banding("tolak staf hrd", ...ts("hrd", { harusOk: true }));
    await banding("tolak staf gudang bukan staf_outlet", ...ts("gudang"));
    await banding("tolak staf gudang staf_outlet", ...ts("gudang", { ...fixture([`update pengguna set permintaan = '{"jenis": "staf_outlet"}' where id = '${P}'`]), harusOk: true }));
    await banding("tolak staf sudah ditugaskan", ...ts("hrd", fixture([`insert into penugasan(pengguna_id, outlet_id, peran) values ('${P}', '${u.o1}', 'kasir')`])));
    await banding("tolak staf owner", ...ts("owner"));
  });
});
