// Uji pembanding M5b-1: progres foto, selesai proyek, urutan timeline, nota belanja proyek.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000008${String(n).padStart(2, "0")}`;
const P1 = "dff579b1-1ce2-453d-b559-ec8f45fda782", P2 = "5e237778-3929-430c-860f-03c9e814e301";
const VERSI = "2026-12-01 03:00:00+00";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/storage\.objects/g, "storage__objects").replace(/\+00'/g, "'")); },
  };
}

d("M5b-1: proyek (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${cast[kk] === "uuid[]" && Array.isArray(v) ? `array[${v.map((x) => `'${x}'`).join(",")}]::uuid[]` : `${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("progres, selesai, timeline", { timeout: T }, async () => {
    const { banding, id } = u;
    const fx = fixture([
      `insert into pekerjaan(id, proyek_id, nama, pic_id, progres) values ('${ID(1)}', '${P1}', 'Cat dinding', '${id.kasir1}', 10), ('${ID(2)}', '${P1}', 'Listrik', null, 0)`,
      `insert into foto_progres(id, pekerjaan_id, path, progres_diajukan, status) values ('${ID(5)}', '${ID(1)}', '${P1}/${ID(1)}/a.jpg', 40, 'menunggu'), ('${ID(6)}', '${ID(1)}', '${P1}/${ID(1)}/b.jpg', 50, 'disetujui')`,
      `insert into jadwal_proyek(id, proyek_id, judul, urutan) values ('${ID(10)}', '${P1}', 'Survey', 1), ('${ID(11)}', '${P1}', 'Bongkar', 2), ('${ID(12)}', '${P1}', 'Pasang', 3)`,
    ]);
    const ok = { ...fx, harusOk: true };
    const aj = (p: string, path: string, prog: number | null) => rpc("ajukan_progres", { p_pekerjaan: p, p_path: path, p_keterangan: "", p_progres: prog }, { p_pekerjaan: "uuid" });
    await banding("ajukan pic", "kasir1", ...aj(ID(1), `${P1}/${ID(1)}/x.jpg`, 60), { ...ok, hasil: () => null });
    await banding("ajukan admin", "adminpusat", ...aj(ID(1), `${P1}/${ID(1)}/y.jpg`, 70), { ...ok, hasil: () => null });
    await banding("ajukan lokasi salah", "kasir1", ...aj(ID(1), `x/${ID(1)}/x.jpg`, 60), fx);
    await banding("ajukan bukan pic", "kasir2", ...aj(ID(1), `${P1}/${ID(1)}/x.jpg`, 60), fx);
    const pr = (f: string, s: boolean) => rpc("periksa_progres", { p_foto: f, p_setuju: s }, { p_foto: "uuid" });
    await banding("periksa setuju", "owner", ...pr(ID(5), true), { ...fx, harusOk: true });
    await banding("periksa tolak", "adminpusat", ...pr(ID(5), false), { ...fx, harusOk: true });
    await banding("periksa sudah", "owner", ...pr(ID(6), true), fx);
    await banding("periksa hrd", "hrd", ...pr(ID(5), true), fx);
    const sp = (p: string, s: boolean, t?: string | null) => rpc("selesaikan_proyek", t === undefined ? { p_id: p, p_selesai: s } : { p_id: p, p_selesai: s, p_tgl: t }, { p_id: "uuid", p_tgl: "date" });
    await banding("selesai tgl", "owner", ...sp(P2, true, "2026-11-20"), { ...fx, harusOk: true });
    await banding("selesai tanpa tgl", "adminpusat", ...sp(P1, true), { ...fx, harusOk: true });
    await banding("buka kembali", "owner", ...sp(P2, false), { ...fx, harusOk: true });
    await banding("selesai hrd", "hrd", ...sp(P1, true), fx);
    await banding("selesai tidak ada", "owner", ...sp(ID(99), true), fx);
    const ut = (ids: string[] | null, dasar: unknown) => rpc("simpan_urutan_timeline", { p_proyek: P1, p_ids: ids, p_dasar: dasar }, { p_proyek: "uuid", p_ids: "uuid[]" });
    const dasar = { [ID(10)]: 1, [ID(11)]: 2, [ID(12)]: 3 };
    await banding("urutan", "owner", ...ut([ID(12), ID(10), ID(11)], dasar), { ...fx, harusOk: true });
    await banding("urutan basi", "owner", ...ut([ID(12), ID(10), ID(11)], { ...dasar, [ID(10)]: 5 }), fx);
    await banding("urutan kurang", "owner", ...ut([ID(12), ID(10)], dasar), fx);
    await banding("urutan ganda", "owner", ...ut([ID(12), ID(12), ID(11)], dasar), fx);
    await banding("urutan kosong", "owner", ...ut([], dasar), fx);
    await banding("urutan dasar bukan objek", "owner", ...ut([ID(10)], [1]), fx);
    await banding("urutan hrd", "hrd", ...ut([ID(12), ID(10), ID(11)], dasar), fx);
  });

  it("nota belanja", { timeout: T }, async () => {
    const { banding, id } = u;
    const NOTA = `${P1}/belanja/${ID(30)}/abc-1.jpg`;
    const fx = fixture([
      `insert into item_rab(id, proyek_id, kategori, nama, satuan, status) values ('${ID(20)}', '${P1}', 'Material', 'Semen', 'sak', 'rencana'), ('${ID(21)}', '${P1}', 'Alat', 'Bor', null, 'rencana'), ('${ID(22)}', '${P2}', 'Material', 'Pasir', 'm3', 'rencana')`,
      `insert into storage.objects(bucket_id, name) values ('proyek', '${NOTA}')`,
      `insert into belanja_proyek(id, proyek_id, tanggal, toko, penanggung_jawab, total, dibuat_oleh, nama_pencatat, permintaan_awal, updated_at) values
        ('${ID(31)}', '${P1}', '2026-11-10', 'TB Lama', 'Budi', 50000, '${id.owner}', 'Owner', '{}', '${VERSI}'),
        ('${ID(32)}', '${P1}', '2026-11-11', 'TB Bayar', 'Budi', 80000, '${id.owner}', 'Owner', '{}', '${VERSI}')`,
      `insert into belanja_proyek_item(id, belanja_id, item_rab_id, nama, kategori, qty, harga_satuan, urutan) values ('${ID(50)}', '${ID(31)}', '${ID(21)}', 'Bor', 'Alat', 1, 50000, 1), ('${ID(51)}', '${ID(32)}', null, 'Paku', 'Lainnya', 2, 40000, 1)`,
      `insert into belanja_proyek_bayar(id, belanja_id, tanggal, jumlah, sumber, metode, dibuat_oleh, nama_pencatat) values ('${ID(40)}', '${ID(32)}', '2026-11-12', 30000, 'dana_proyek', 'tunai', '${id.owner}', 'Owner')`,
    ]);
    const ok = { ...fx, harusOk: true };
    const data = (x: Record<string, unknown> = {}) => ({ tanggal: "2026-11-15", toko: " TB Maju ", penanggung_jawab: " Andi ", nomor_nota: " N-01 ", catatan: "ok", nota_path: NOTA,
      items: [{ item_rab_id: ID(20), qty: "2.5", harga_satuan: 61001 }, { nama: " Kuas ", qty: 3, harga_satuan: "12000", satuan: " pcs ", kategori: "" }], ...x });
    const sb = (idn: string, versi: string | null, dd: unknown, proyek = P1) => rpc("simpan_belanja_proyek", { p_id: idn, p_proyek: proyek, p_versi: versi, p_data: dd }, { p_id: "uuid", p_proyek: "uuid", p_versi: "timestamptz" });
    await banding("nota baru", "owner", ...sb(ID(30), null, data()), ok);
    await banding("nota baru + bayar", "adminpusat", ...sb(ID(33), null, data({ nota_path: null, nota_dp: true, pembayaran: { id: ID(41), tanggal: "2026-11-16", jumlah: 10000, sumber: "dana_proyek", metode: "transfer" } })), ok);
    await banding("nota ubah", "owner", ...sb(ID(31), VERSI, data({ nota_path: "" })), ok);
    await banding("nota ubah basi", "owner", ...sb(ID(31), "2026-12-01 04:00:00+00", data()), fx);
    await banding("nota tidak ditemukan", "owner", ...sb(ID(34), VERSI, data()), fx);
    await banding("nota lokasi salah", "owner", ...sb(ID(34), null, data({ nota_path: "x/y.jpg" })), fx);
    await banding("nota belum terunggah", "owner", ...sb(ID(34), null, data({ nota_path: `${P1}/belanja/${ID(34)}/abc.jpg` })), fx);
    await banding("nota tanpa toko", "owner", ...sb(ID(34), null, data({ toko: "  " })), fx);
    await banding("nota items bukan daftar", "owner", ...sb(ID(34), null, data({ items: {} })), fx);
    await banding("nota items kosong", "owner", ...sb(ID(34), null, data({ items: [] })), fx);
    await banding("nota qty 4 desimal", "owner", ...sb(ID(34), null, data({ items: [{ nama: "A", qty: "1.2345", harga_satuan: 1 }] })), fx);
    await banding("nota rab proyek lain", "owner", ...sb(ID(34), null, data({ items: [{ item_rab_id: ID(22), qty: 1, harga_satuan: 1 }] })), fx);
    await banding("nota tanpa nama", "owner", ...sb(ID(34), null, data({ items: [{ qty: 1, harga_satuan: 1 }] })), fx);
    await banding("nota total nol", "owner", ...sb(ID(34), null, data({ items: [{ nama: "A", qty: 1, harga_satuan: 0 }] })), fx);
    await banding("nota kurang dari bayar", "owner", ...sb(ID(32), VERSI, data({ nota_path: null, items: [{ nama: "A", qty: 1, harga_satuan: 1000 }] })), fx);
    await banding("nota tanggal lewat bayar", "owner", ...sb(ID(32), VERSI, data({ nota_path: null, tanggal: "2026-11-13" })), fx);
    await banding("nota hrd", "hrd", ...sb(ID(34), null, data()), fx);
    const bt = (idn: string, v: string | null, al: string) => rpc("batalkan_belanja_proyek", { p_id: idn, p_versi: v, p_alasan: al }, { p_id: "uuid", p_versi: "timestamptz" });
    await banding("batal", "owner", ...bt(ID(31), VERSI, "  salah input  "), ok);
    await banding("batal ada bayar", "owner", ...bt(ID(32), VERSI, "salah input"), fx);
    await banding("batal alasan pendek", "owner", ...bt(ID(31), VERSI, " abc "), fx);
    await banding("batal basi", "owner", ...bt(ID(31), null, "salah input"), fx);
    const hp = (idn: string, v: string | null, al: string, akui: boolean | null) => rpc("hapus_belanja_proyek", { p_id: idn, p_versi: v, p_alasan: al, p_akui_pembayaran: akui }, { p_id: "uuid", p_versi: "timestamptz" });
    await banding("hapus", "owner", ...hp(ID(31), VERSI, "dobel nota", null), ok);
    await banding("hapus ada bayar diakui", "adminpusat", ...hp(ID(32), VERSI, "dobel nota", true), ok);
    await banding("hapus ada bayar belum diakui", "owner", ...hp(ID(32), VERSI, "dobel nota", false), fx);
    await banding("hapus ulang idempoten", "owner", ...hp(ID(31), VERSI, "dobel nota", null), { ...fx, harusOk: true,
      pg: fx.pg + `;\nupdate belanja_proyek set batal_at = '${VERSI}', alasan_batal = 'Hapus nota: dobel nota' where id = '${ID(31)}'`,
      my: async (c) => { await fx.my(c); await c.query(`update belanja_proyek set batal_at = '2026-12-01 03:00:00', alasan_batal = 'Hapus nota: dobel nota' where id = '${ID(31)}'`); } });
    await banding("hapus alasan pendek", "owner", ...hp(ID(31), VERSI, "abc", null), fx);
  });
});
