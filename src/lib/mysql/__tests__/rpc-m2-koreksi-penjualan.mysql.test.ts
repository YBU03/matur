// Uji pembanding M2: simpan_koreksi_penjualan (tambah/edit/hapus/pulihkan, pratinjau, idempotensi, SO melewati stok).
// sidik_preview tidak identik byte antar database (skala numeric) → tiap sisi memakai sidik pratinjaunya sendiri.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 400000;
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec", M2 = "e1d7a4d1-bfd8-4ff7-860b-a2bafd3f29ab", VM2 = "24648ede-3acb-463e-94b8-f29a7a734a58", V1 = "ea26cae6-1714-4f41-ab7c-a19de1b7be81";
const T2 = "df3c55dd-1e63-4ca8-9cae-c35a6a1e8886", T3 = "600151ab-cf3c-4f77-9ad2-67460c5e6372";
const S1 = "d64a6db1-7bbc-4638-be4d-1eea341198f6", SBUKA = "39d37d34-9eb6-450b-8a07-929a3886c6ee";
const REQ = ["0d000000-0000-4000-8000-0000000004a1", "0d000000-0000-4000-8000-0000000004a2", "0d000000-0000-4000-8000-0000000004a3", "0d000000-0000-4000-8000-0000000004a4"];
const OP = "0d000000-0000-4000-8000-0000000004b1", BAHAN_SO = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
type Json = Record<string, unknown>;

const normal = (h: unknown): unknown => {
  const x = samarId(h) as Json | null;
  if (!x || typeof x !== "object") return x;
  const y = { ...x };
  if ("sidik_preview" in y) y.sidik_preview = "<SIDIK>";
  if (Array.isArray(y.stok_dilewati_so)) y.stok_dilewati_so = [...y.stok_dilewati_so].sort();
  return y;
};

d("M2: simpan_koreksi_penjualan (PG vs MySQL)", async () => {
  const KP = await import("../rpc/koreksi-penjualan");
  const RK = await import("../rpc/rekonsiliasi");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("koreksi penjualan", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const pgDasar = `set session_replication_role = replica; update sesi_kas set tanggal_shift = '2026-12-30' where id = '${S1}'; update pos_perangkat set antrean_jumlah = 0 where outlet_id = '${o1}'; set session_replication_role = origin`;
    const myDasar = async (c: PoolConnection) => {
      await c.query("UPDATE sesi_kas SET tanggal_shift = '2026-12-30' WHERE id = ?", [S1]);
      await c.query("UPDATE pos_perangkat SET antrean_jumlah = 0 WHERE outlet_id = ?", [o1]);
    };
    const pgSo = `set session_replication_role = replica; insert into opname(id, mode, outlet_id, tanggal, total_nilai, created_at) values ('${OP}', 'asli', '${o1}', '2026-12-30', 0, '2026-12-30 23:00:00+00');
      insert into item_opname(opname_id, bahan_id, qty_sistem, qty_fisik, harga_unit, nilai) values ('${OP}', '${BAHAN_SO}', 1, 1, 0, 0); set session_replication_role = origin`;
    const mySo = async (c: PoolConnection) => {
      await c.query("INSERT INTO opname (id, mode, outlet_id, tanggal, total_nilai, created_at) VALUES (?, 'asli', ?, '2026-12-30', 0, '2026-12-30 23:00:00')", [OP, o1]);
      await c.query("INSERT INTO item_opname (id, opname_id, bahan_id, qty_sistem, qty_fisik, harga_unit, nilai) VALUES (UUID(), ?, ?, 1, 1, 0, 0)", [OP, BAHAN_SO]);
    };
    // sidik transaksi baru memuat id item/pembayaran acak & waktu pencatatan → berbeda antar database
    const abaikan = ["penjualan_internal__permintaan.payload", "penjualan_internal__permintaan.hasil", "log_aktivitas.nilai_baru.data.sidik", "log_aktivitas.nilai_lama.sidik",
      "log_aktivitas.nilai_baru.data.items[]", "log_aktivitas.nilai_baru.data.bayar[]", "log_aktivitas.nilai_lama.items[]", "log_aktivitas.nilai_lama.bayar[]"]; // ORDER BY id acak
    const isi = { pg: pgDasar, my: myDasar, abaikan, hasil: normal };

    /** p (+ sidik transaksi saat ini bila `sidik`), dengan sidik_preview dari pratinjau sisi masing-masing bila `simpan`. */
    const pgP = (p: Json, sidik: string | null) => (sidik ? `(${lit(p)} || jsonb_build_object('sidik', rincian_koreksi_penjualan('${sidik}')->>'sidik'))` : lit(p));
    const myP = async (k: Konteks, p: Json, sidik: string | null) => (sidik ? { ...p, sidik: (await RK.rincianKoreksiPenjualan(k, { tid: sidik }) as Json | null)?.sidik ?? null } : p);
    const panggil = (p: Json, opsi: { sidik?: string; simpan?: boolean } = {}) => {
      const P = pgP(p, opsi.sidik ?? null);
      const pg = opsi.simpan ? `select simpan_koreksi_penjualan(${P} || jsonb_build_object('sidik_preview', simpan_koreksi_penjualan(${P} || '{"pratinjau":true}')->>'sidik_preview'))` : `select simpan_koreksi_penjualan(${P})`;
      const my = async (k: Konteks) => {
        const q0 = await myP(k, p, opsi.sidik ?? null);
        if (!opsi.simpan) return KP.simpanKoreksiPenjualan(k, { p: q0 });
        const pr = (await KP.simpanKoreksiPenjualan(k, { p: { ...q0, pratinjau: true } })) as Json;
        return KP.simpanKoreksiPenjualan(k, { p: { ...q0, sidik_preview: pr.sidik_preview } });
      };
      return [pg, my] as const;
    };
    const tambah: Json = { request_id: REQ[0], aksi: "tambah", alasan: "  susulan uji  ", outlet_id: o1, sesi_id: S1, tanggal: "2026-12-30", jam: "20:15", jam_pasti: true, kanal: "gofood", metode: "qris",
      items: [{ menu_id: M1, qty: 2, harga: 16000, varian_ids: [V1, V1] }, { menu_id: M2, qty: 1, harga: 17000, varian_ids: [VM2] }], diskon: 1000 };
    await banding("pratinjau tambah", "owner", ...panggil({ ...tambah, pratinjau: true }), { ...isi, harusOk: true });
    await banding("simpan tambah", "owner", ...panggil(tambah, { simpan: true }), { ...isi, harusOk: true });
    await banding("simpan tambah jam dini", "finance", ...panggil({ ...tambah, jam: "01:30", metode: "tunai", diskon: 0 }, { simpan: true }), { ...isi, harusOk: true });
    await banding("simpan tambah SO", "owner", ...panggil(tambah, { simpan: true }), { ...isi, pg: `${pgDasar}; ${pgSo}`, my: async (c) => { await myDasar(c); await mySo(c); }, harusOk: true });
    const edit: Json = { request_id: REQ[1], aksi: "edit", alasan: "salah input menu", id: T2, tanggal: "2026-12-30", kanal: "langsung", metode: "debit", items: [{ menu_id: M1, qty: 3, harga: 15000 }], diskon: 500 };
    await banding("pratinjau edit", "owner", ...panggil({ ...edit, pratinjau: true }, { sidik: T2 }), { ...isi, harusOk: true });
    await banding("simpan edit", "owner", ...panggil(edit, { sidik: T2, simpan: true }), { ...isi, harusOk: true });
    await banding("simpan edit SO", "owner", ...panggil(edit, { sidik: T2, simpan: true }), { ...isi, pg: `${pgDasar}; ${pgSo}`, my: async (c) => { await myDasar(c); await mySo(c); }, harusOk: true });
    const hapus: Json = { request_id: REQ[2], aksi: "hapus", alasan: "transaksi ganda", id: T2 };
    await banding("simpan hapus", "owner", ...panggil(hapus, { sidik: T2, simpan: true }), { ...isi, harusOk: true });
    // pulihkan: hapus dulu (fixture) lalu pulihkan dengan sidik baru
    const setKlaim = (siapa: string) => `select set_config('request.jwt.claims', '${JSON.stringify({ sub: id[siapa], role: "authenticated" })}', true), set_config('request.jwt.claim.sub', '${id[siapa]}', true)`;
    const [pgHapus, myHapus] = panggil(hapus, { sidik: T2, simpan: true });
    const sudahHapus = {
      ...isi,
      pg: `${pgDasar}; ${setKlaim("owner")}; ${pgHapus}`,
      my: async (c: PoolConnection) => { await myDasar(c); await myHapus({ c, uid: id.owner }); },
    };
    await banding("simpan pulihkan", "owner", ...panggil({ request_id: REQ[3], aksi: "pulihkan", alasan: "ternyata sah", id: T2 }, { sidik: T2, simpan: true }), { ...sudahHapus, harusOk: true });
    await banding("ulang id beda data", "owner", ...panggil({ ...hapus, alasan: "lain lagi" }, { sidik: T2, simpan: true }), sudahHapus);
    await banding("ulang id pengguna lain", "finance", ...panggil(hapus, { sidik: T2, simpan: true }), sudahHapus);
    await banding("pulihkan tanpa log", "owner", ...panggil({ request_id: REQ[3], aksi: "pulihkan", alasan: "uji", id: T2 }, { sidik: T2, simpan: true }), isi);

    const gagal: [string, string, Json, { sidik?: string; simpan?: boolean }?][] = [
      ["kasir", "kasir1", tambah], ["spv", "spv", tambah], ["alasan pendek", "owner", { ...tambah, alasan: " ab " }], ["aksi salah", "owner", { ...tambah, aksi: "ubah" }],
      ["tanpa request", "owner", { ...tambah, request_id: null }], ["shift buka", "owner", { ...tambah, sesi_id: SBUKA }], ["tanggal salah", "owner", { ...tambah, tanggal: "2026-12-29" }],
      ["tanggal masa depan", "owner", { ...tambah, tanggal: "2027-01-05" }], ["jam salah", "owner", { ...tambah, jam: "25:00" }], ["jam detik", "owner", { ...tambah, jam: "20:15:00" }],
      ["kanal salah", "owner", { ...tambah, kanal: "warung" }], ["tanpa metode", "owner", { ...tambah, metode: null }], ["items kosong", "owner", { ...tambah, items: [] }],
      ["menu salah", "owner", { ...tambah, items: [{ menu_id: T2, qty: 1, harga: 1 }] }], ["qty 0", "owner", { ...tambah, items: [{ menu_id: M1, qty: 0, harga: 1 }] }],
      ["harga minus", "owner", { ...tambah, items: [{ menu_id: M1, qty: 1, harga: -1 }] }], ["varian lain menu", "owner", { ...tambah, items: [{ menu_id: M1, qty: 1, harga: 1, varian_ids: [VM2] }] }],
      ["diskon besar", "owner", { ...tambah, diskon: 49000 }], ["sidik pratinjau salah", "owner", { ...tambah, sidik_preview: "x" }],
      ["edit sidik salah", "owner", { ...edit, sidik: "x" }], ["edit outlet lain", "spv", edit, { sidik: T2 }], ["edit tak ada", "owner", { ...edit, id: REQ[0] }],
      ["edit shift buka", "owner", { ...edit, id: T3 }, { sidik: T3 }], ["pulihkan bukan sampah", "owner", { ...hapus, aksi: "pulihkan" }, { sidik: T2, simpan: true }],
    ];
    for (const [n, s, p, o] of gagal) await banding(`gagal ${n}`, s, ...panggil(p, o ?? {}), isi);
    await banding("gagal antrean offline", "owner", ...panggil(tambah, { simpan: true }), { abaikan, hasil: normal, pg: `set session_replication_role = replica; update sesi_kas set tanggal_shift = '2026-12-30' where id = '${S1}'; set session_replication_role = origin`, my: async (c) => { await c.query("UPDATE sesi_kas SET tanggal_shift = '2026-12-30' WHERE id = ?", [S1]); } });
  });
});
