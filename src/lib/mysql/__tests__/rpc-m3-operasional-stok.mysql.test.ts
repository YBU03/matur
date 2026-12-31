// Uji pembanding M3b: simpan_opname_terukur, terima_belanja_bahan, salin_katalog_outlet.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const B1 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e", B2 = "cc5d622b-5b12-4901-a634-48f5edf8f8c8", B3 = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
const BL = "4c97c7f4-1343-44fa-942a-72c3b1aad03c", BL_DONE = "8b6ec198-b3c2-45ec-91f9-cba3e5d4991a";
const O3 = "0d000000-0000-4000-8000-000000000801";
const RQ = (n: number) => `0d000000-0000-4000-8000-0000000008${String(n).padStart(2, "0")}`;

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/usaha_internal\.perintah/g, "usaha_internal__perintah")); },
  };
}

d("M3b: SO terukur, terima belanja, salin katalog (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const p1 = (nama: string, p: unknown) => [`select ${nama}(${lit(p)})`, (k: Konteks) => R.panggilRpc(k, nama, { p })] as const;

  it("opname terukur", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const dulu = { outlet_id: o1, request_id: RQ(90), tanggal: "2026-12-29", items: [{ bahan_id: B1, qty_fisik: 1, qty_sistem: 1 }] };
    const fx = fixture([
      `update bahan set harga_jual_gudang = 1500, konversi = 4 where id = '${B1}'`, `update bahan set harga_beli = 1000 where id = '${B2}'`, `update bahan set harga_beli = 300, konversi = 3 where id = '${B3}'`,
      `insert into opname(id, mode, outlet_id, tanggal, dibuat_oleh, request_id, request_hash, created_at) values ('${RQ(91)}', 'asli', '${o1}', '2026-12-29', '${id.spv}', '${RQ(90)}', md5('${'{"items": [{"bahan_id": "' + B1 + '", "qty_fisik": 1, "qty_sistem": 1}], "tanggal": "2026-12-29", "outlet_id": "' + o1 + '", "request_id": "' + RQ(90) + '"}'}'), '2026-12-29 03:00:00')`,
    ]);
    const ok = { ...fx, harusOk: true, hasil: samarId };
    const so = (n: number, x: Record<string, unknown>) => ({ outlet_id: o1, request_id: RQ(n), tanggal: "2026-12-30", catatan: "SO akhir tahun", ...x });
    await banding("so spv", "spv", ...p1("simpan_opname_terukur", so(1, { items: [{ bahan_id: B1, qty_fisik: "4990.5", qty_sistem: 5000 }, { bahan_id: B2, qty_fisik: 3, qty_sistem: "0" }] })), ok);
    await banding("so sama persis", "kasir1", ...p1("simpan_opname_terukur", so(2, { items: [{ bahan_id: B1, qty_fisik: 5000, qty_sistem: 5000 }] })), ok);
    await banding("so hrd outlet 2", "hrd", ...p1("simpan_opname_terukur", so(3, { outlet_id: o2, items: [{ bahan_id: B3, qty_fisik: 6, qty_sistem: 0 }] })), ok);
    await banding("so idempoten", "spv", ...p1("simpan_opname_terukur", dulu), { ...fx, harusOk: true });
    await banding("so idempoten beda", "spv", ...p1("simpan_opname_terukur", { ...dulu, catatan: "x" }), fx);
    await banding("so stok berubah", "spv", ...p1("simpan_opname_terukur", so(4, { items: [{ bahan_id: B1, qty_fisik: 1, qty_sistem: 4999 }] })), fx);
    await banding("so 4 desimal", "spv", ...p1("simpan_opname_terukur", so(4, { items: [{ bahan_id: B1, qty_fisik: 1.2345, qty_sistem: 5000 }] })), fx);
    await banding("so berulang", "spv", ...p1("simpan_opname_terukur", so(4, { items: [{ bahan_id: B1, qty_fisik: 1, qty_sistem: 5000 }, { bahan_id: B1, qty_fisik: 1, qty_sistem: 5000 }] })), fx);
    await banding("so kosong", "spv", ...p1("simpan_opname_terukur", so(4, { items: [] })), fx);
    await banding("so tanggal depan", "spv", ...p1("simpan_opname_terukur", so(4, { tanggal: "2099-01-01", items: [{ bahan_id: B1, qty_fisik: 1, qty_sistem: 5000 }] })), fx);
    await banding("so tanpa request", "spv", ...p1("simpan_opname_terukur", { outlet_id: o1, tanggal: "2026-12-30", items: [] }), fx);
    await banding("so kasir outlet lain", "kasir1", ...p1("simpan_opname_terukur", so(4, { outlet_id: o2, items: [{ bahan_id: B1, qty_fisik: 1, qty_sistem: 0 }] })), fx);
    await banding("so mitra", "mitra", ...p1("simpan_opname_terukur", so(4, { items: [{ bahan_id: B1, qty_fisik: 1, qty_sistem: 5000 }] })), fx);
  });

  it("terima belanja", { timeout: T }, async () => {
    const { banding } = u;
    const it2 = `[{"bahan_id":"${B1}","nama":"a","qty":5},{"bahan_id":"${B2}","nama":"b","qty":2.5}]`;
    const fx = fixture([`update belanja_bahan_outlet set items = '${it2}' where id = '${BL}'`,
      `update belanja_bahan_outlet set items = '${it2}', hasil = '[{"bahan_id":"${B1}","qty":5}]', catatan = 'oke' where id = '${BL_DONE}'`]);
    const ok = { ...fx, harusOk: true };
    await banding("terima penuh", "kasir2", ...p1("terima_belanja_bahan", { id: BL, items: [{ bahan_id: B2, qty: 2.5 }, { bahan_id: B1, qty: "5" }] }), ok);
    await banding("terima kurang", "spv", ...p1("terima_belanja_bahan", { id: BL, items: [{ bahan_id: B1, qty: 4 }, { bahan_id: B2, qty: 0 }], catatan: "  rusak satu  " }), ok);
    await banding("terima kurang tanpa catatan", "spv", ...p1("terima_belanja_bahan", { id: BL, items: [{ bahan_id: B1, qty: 4 }, { bahan_id: B2, qty: 2.5 }] }), fx);
    await banding("terima lebih", "spv", ...p1("terima_belanja_bahan", { id: BL, items: [{ bahan_id: B1, qty: 6 }, { bahan_id: B2, qty: 2.5 }], catatan: "lebih" }), fx);
    await banding("terima kurang item", "spv", ...p1("terima_belanja_bahan", { id: BL, items: [{ bahan_id: B1, qty: 5 }] }), fx);
    await banding("terima duplikat", "spv", ...p1("terima_belanja_bahan", { id: BL, items: [{ bahan_id: B1, qty: 5 }, { bahan_id: B1, qty: 5 }] }), fx);
    await banding("terima kasir outlet lain", "kasir1", ...p1("terima_belanja_bahan", { id: BL, items: [] }), fx);
    await banding("sudah diterima sama", "owner", ...p1("terima_belanja_bahan", { id: BL_DONE, items: [{ bahan_id: B1, qty: 5.0 }], catatan: " oke" }), ok);
    await banding("sudah diterima beda", "owner", ...p1("terima_belanja_bahan", { id: BL_DONE, items: [{ bahan_id: B1, qty: 4 }], catatan: "oke" }), fx);
    await banding("belanja hilang", "owner", ...p1("terima_belanja_bahan", { id: RQ(99), items: [] }), fx);
  });

  it("salin katalog", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const dulu = { outlet_id: O3, request_id: RQ(70) };
    const fx = fixture([`insert into outlet(id, nama, mode, katalog_bersama) values ('${O3}', 'Outlet Baru', 'asli', true)`,
      `insert into usaha_internal.perintah(id, pengguna_id, payload, hasil) values ('${RQ(70)}', '${id.owner}', '${JSON.stringify(dulu)}', '{"jumlah_menu":7}')`,
      `insert into isi_titipan(menu_id, barang_id, qty) values ('e1d7a4d1-bfd8-4ff7-860b-a2bafd3f29ab', '5810650b-cdc5-4a52-921c-87b26e8be7c4', 2)`]);
    const ok = { ...fx, harusOk: true };
    await banding("salin dari outlet 1", "owner", ...p1("salin_katalog_outlet", { outlet_id: O3, asal: o1, request_id: RQ(1) }), ok);
    await banding("mulai kosong", "adminpusat", ...p1("salin_katalog_outlet", { outlet_id: O3, asal: "", request_id: RQ(2) }), ok);
    await banding("salin idempoten", "owner", ...p1("salin_katalog_outlet", dulu), ok);
    await banding("salin idempoten beda", "owner", ...p1("salin_katalog_outlet", { ...dulu, asal: o1 }), fx);
    await banding("salin ada transaksi", "owner", ...p1("salin_katalog_outlet", { outlet_id: o2, asal: o1, request_id: RQ(3) }), fx);
    await banding("salin sumber sama", "owner", ...p1("salin_katalog_outlet", { outlet_id: O3, asal: O3, request_id: RQ(3) }), fx);
    await banding("salin sumber hilang", "owner", ...p1("salin_katalog_outlet", { outlet_id: O3, asal: RQ(98), request_id: RQ(3) }), fx);
    await banding("salin tanpa request", "owner", ...p1("salin_katalog_outlet", { outlet_id: O3 }), fx);
    await banding("salin gudang", "gudang", ...p1("salin_katalog_outlet", { outlet_id: O3, request_id: RQ(3) }), fx);
  });
});
