// Uji pembanding M3b: kelola_stok_outlet (setelan/koreksi/waste/restock/transfer/proses/terima) + laporan_stok_outlet.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const B1 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e", B2 = "cc5d622b-5b12-4901-a634-48f5edf8f8c8", B3 = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
const RQ = (n: number) => `0d000000-0000-4000-8000-0000000005${String(n).padStart(2, "0")}`;
const PM = "0d000000-0000-4000-8000-000000000591", TR = "0d000000-0000-4000-8000-000000000592";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/stok_outlet_internal\.perintah/g, "stok_outlet_internal__perintah")); },
  };
}

d("M3b: kelola & laporan stok outlet (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const ks = (p: unknown) => [`select kelola_stok_outlet(${lit(p)})`, (k: Konteks) => R.panggilRpc(k, "kelola_stok_outlet", { p })] as const;

  it("kelola stok outlet", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const dulu = { request_id: RQ(90), aksi: "setelan", outlet_id: o1, bahan_id: B2, minimum: 3, alasan: "lama" };
    const fx = fixture([
      `update bahan set harga_jual_gudang = 1500, konversi = 4, satuan_beli = 'pack' where id = '${B1}'`,
      `update bahan set harga_jual_gudang = 999 where id = '${B2}'`,
      `insert into stok_outlet_internal.perintah(id, pengguna, payload, hasil, created_at) values ('${RQ(90)}', '${id.owner}', '${JSON.stringify(dulu)}', '{"ok":"lama","id":"${RQ(90)}"}', '2026-12-29 03:00:00')`,
      `insert into permintaan_stok_outlet(id, outlet_id, items, catatan, oleh, status, created_at, updated_at) values ('${PM}', '${o1}', '[{"bahan_id":"${B1}","nama":"x","satuan":"gram","jumlah":10},{"bahan_id":"${B2}","nama":"y","satuan":"gram","jumlah":2}]', 'minta', '${id.spv}', 'diminta', '2026-12-29 03:00:00', '2026-12-29 03:00:00')`,
      `insert into transfer_stok_terima(id, asal, tujuan, items, catatan, oleh, created_at) values ('${TR}', '${o1}', '${o2}', '[{"bahan_id":"${B1}","nama":"x","satuan":"gram","jumlah":3.5},{"bahan_id":"${B3}","nama":"z","satuan":"gram","jumlah":0}]', 'kirim', '${id.spv}', '2026-12-29 03:00:00')`,
    ]);
    const ok = { ...fx, harusOk: true };
    const s = (n: number, x: Record<string, unknown>) => ({ request_id: RQ(n), alasan: "uji alasan", ...x });
    // setelan
    await banding("setelan baru", "owner", ...ks(s(1, { aksi: "setelan", outlet_id: o2, bahan_id: B2, minimum: "2.5", aktif: "false" })), ok);
    await banding("setelan ubah", "spv", ...ks(s(2, { aksi: "setelan", outlet_id: o1, bahan_id: B1, minimum: 7 })), ok);
    await banding("setelan 4 desimal", "owner", ...ks(s(3, { aksi: "setelan", outlet_id: o1, bahan_id: B1, minimum: 1.2345 })), fx);
    await banding("setelan negatif", "owner", ...ks(s(3, { aksi: "setelan", outlet_id: o1, bahan_id: B1, minimum: -1 })), fx);
    await banding("setelan bahan salah", "owner", ...ks(s(3, { aksi: "setelan", outlet_id: o1, bahan_id: RQ(99), minimum: 1 })), fx);
    await banding("setelan kasir", "kasir1", ...ks(s(3, { aksi: "setelan", outlet_id: o1, bahan_id: B1, minimum: 1 })), fx);
    await banding("tanpa login", null, ...ks(s(3, { aksi: "setelan", outlet_id: o1, bahan_id: B1, minimum: 1 })), fx);
    await banding("alasan pendek", "owner", ...ks({ request_id: RQ(3), aksi: "setelan", outlet_id: o1, bahan_id: B1, minimum: 1, alasan: " a " }), fx);
    await banding("request salah", "owner", ...ks({ request_id: "abc", aksi: "setelan", alasan: "uji alasan" }), fx);
    await banding("idempoten sama", "owner", ...ks(dulu), ok);
    await banding("idempoten beda", "owner", ...ks({ ...dulu, minimum: 4 }), fx);
    await banding("aksi tidak dikenal", "owner", ...ks(s(4, { aksi: "hapus", outlet_id: o1 })), fx);
    await banding("outlet hilang", "owner", ...ks(s(4, { aksi: "setelan", outlet_id: RQ(98), bahan_id: B1, minimum: 1 })), fx);
    // koreksi & waste
    await banding("koreksi", "spv", ...ks(s(5, { aksi: "koreksi", outlet_id: o1, bahan_id: B1, jumlah: "4800.5", stok_sebelum: 5000 })), ok);
    await banding("koreksi stok baru", "gudang", ...ks(s(6, { aksi: "koreksi", outlet_id: o2, bahan_id: B3, jumlah: 10, stok_sebelum: "0" })), ok);
    await banding("koreksi stok berubah", "owner", ...ks(s(7, { aksi: "koreksi", outlet_id: o1, bahan_id: B1, jumlah: 1, stok_sebelum: 4999 })), fx);
    await banding("koreksi tanpa sebelum", "owner", ...ks(s(7, { aksi: "koreksi", outlet_id: o1, bahan_id: B1, jumlah: 1 })), fx);
    await banding("waste", "owner", ...ks(s(8, { aksi: "waste", outlet_id: o1, bahan_id: B1, jumlah: 12.25, stok_sebelum: 5000 })), ok);
    await banding("waste nol", "owner", ...ks(s(8, { aksi: "waste", outlet_id: o1, bahan_id: B1, jumlah: 0, stok_sebelum: 5000 })), fx);
    await banding("waste lebih", "owner", ...ks(s(8, { aksi: "waste", outlet_id: o1, bahan_id: B1, jumlah: 5001, stok_sebelum: 5000 })), fx);
    await banding("foto salah", "owner", ...ks(s(8, { aksi: "waste", outlet_id: o1, bahan_id: B1, jumlah: 1, stok_sebelum: 5000, foto: "x/y.jpg" })), fx);
    await banding("foto tidak ada", "owner", ...ks(s(8, { aksi: "waste", outlet_id: o1, bahan_id: B1, jumlah: 1, stok_sebelum: 5000, foto: `${o1}/${id.owner}/${RQ(97)}.jpg` })), fx);
    // restock & transfer
    await banding("restock", "spv", ...ks(s(9, { aksi: "restock", outlet_id: o1, items: [{ bahan_id: B2, jumlah: "2.50" }, { bahan_id: B3, jumlah: 1 }] })), ok);
    await banding("restock berulang", "spv", ...ks(s(10, { aksi: "restock", outlet_id: o1, items: [{ bahan_id: B1, jumlah: 1 }, { bahan_id: B1, jumlah: 1 }] })), fx);
    await banding("restock kosong", "spv", ...ks(s(10, { aksi: "restock", outlet_id: o1, items: [] })), fx);
    await banding("restock objek", "spv", ...ks(s(10, { aksi: "restock", outlet_id: o1, items: { a: 1 } })), fx);
    await banding("restock nonaktif", "owner", ...ks(s(10, { aksi: "restock", outlet_id: o2, items: [{ bahan_id: B1, jumlah: 1 }] })), { ...fx, pg: fx.pg + `;\nupdate setelan_stok_outlet set aktif = false where outlet_id = '${o2}' and bahan_id = '${B1}'`,
      my: async (c: PoolConnection) => { await fx.my(c); await c.query(`update setelan_stok_outlet set aktif = 0 where outlet_id = '${o2}' and bahan_id = '${B1}'`); } });
    await banding("transfer", "spv", ...ks(s(11, { aksi: "transfer", outlet_id: o1, tujuan: o2, items: [{ bahan_id: B2, jumlah: 1.125 }] })), ok);
    await banding("transfer sama", "spv", ...ks(s(12, { aksi: "transfer", outlet_id: o1, tujuan: o1, items: [{ bahan_id: B2, jumlah: 1 }] })), fx);
    // proses / batal restock
    await banding("proses restock", "gudang", ...ks(s(13, { aksi: "proses_restock", id: PM })), { ...ok, hasil: samarId });
    await banding("proses restock spv", "spv", ...ks(s(13, { aksi: "proses_restock", id: PM })), fx);
    await banding("batal restock", "spv", ...ks(s(14, { aksi: "batal_restock", id: PM })), ok);
    await banding("restock tidak ada", "owner", ...ks(s(14, { aksi: "batal_restock", id: RQ(96) })), fx);
    // terima / batal transfer
    await banding("terima transfer", "spv", ...ks(s(15, { aksi: "terima_transfer", id: TR })), ok);
    await banding("terima transfer kasir", "kasir2", ...ks(s(15, { aksi: "terima_transfer", id: TR })), fx);
    await banding("batal transfer", "owner", ...ks(s(16, { aksi: "batal_transfer", id: TR })), ok);
    await banding("terima tidak cukup", "owner", ...ks(s(17, { aksi: "terima_transfer", id: TR })), { ...fx, pg: fx.pg + `;\nupdate transfer_stok_terima set items = '[{"bahan_id":"${B1}","nama":"Gula","satuan":"gram","jumlah":99999}]' where id = '${TR}'`,
      my: async (c: PoolConnection) => { await fx.my(c); await c.query(`update transfer_stok_terima set items = '[{"bahan_id":"${B1}","nama":"Gula","satuan":"gram","jumlah":99999}]' where id = '${TR}'`); } });
  });

  it("laporan stok outlet", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const fx = fixture([
      `insert into mutasi_stok(id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan, dibuat_oleh, created_at) values
        ('0d000000-0000-4000-8000-000000000581', 'asli', '${o1}', '${B1}', -2.5, 'waste', '${RQ(80)}', 'uji', '${id.spv}', '2026-12-28 05:00:00'),
        ('0d000000-0000-4000-8000-000000000582', 'asli', '${o1}', '${B2}', 4, 'koreksi', null, 'uji', null, '2026-12-28 05:00:00'),
        ('0d000000-0000-4000-8000-000000000583', 'asli', '${o2}', '${B3}', 6, 'transfer_masuk', null, 'uji', '${id.owner}', '2026-12-29 05:00:00')`,
      `insert into stok_outlet_internal.perintah(id, pengguna, payload, hasil, created_at) values
        ('${RQ(80)}', '${id.spv}', '{"aksi":"waste","foto":"a/b.jpg","outlet_id":"${o1}","bahan_id":"${B1}"}', '{}', '2026-12-28 05:00:00'),
        ('${RQ(81)}', '${id.owner}', '{"aksi":"setelan","outlet_id":"${o1}","bahan_id":"${B2}","alasan":"min","minimum":"2.50","aktif":false}', '{}', '2026-12-28 06:00:00')`,
    ]);
    const lp = (a: Record<string, unknown>, pg: string) => [`select laporan_stok_outlet(${pg})`, (k: Konteks) => R.panggilRpc(k, "laporan_stok_outlet", a)] as const;
    for (const [siapa, o] of [["owner", o1], ["owner", null], ["spv", o2], ["finance", null], ["hrd", o1], ["kasir1", o1], ["spv", null], ["manajer", null]] as const) {
      await banding(`laporan ${siapa} ${o}`, siapa, ...lp({ p_outlet: o, p_awal: "2026-12-01", p_akhir: "2026-12-30" }, `${o ? `'${o}'` : "null"}, '2026-12-01', '2026-12-30'`), fx);
    }
    await banding("laporan bahan", "owner", ...lp({ p_outlet: o1, p_awal: "2026-12-27", p_akhir: "2026-12-29", p_bahan: B1 }, `'${o1}', '2026-12-27', '2026-12-29', '${B1}'`), fx);
    await banding("laporan kursor", "owner", ...lp({ p_outlet: o1, p_awal: "2026-12-01", p_akhir: "2026-12-30", p_cursor_waktu: "2026-12-28T05:00:00Z", p_cursor_id: "0d000000-0000-4000-8000-000000000582" },
      `'${o1}', '2026-12-01', '2026-12-30', null, '2026-12-28T05:00:00Z', '0d000000-0000-4000-8000-000000000582'`), fx);
    await banding("laporan batas", "owner", ...lp({ p_outlet: null, p_awal: "2026-12-01", p_akhir: "2026-12-30", p_batas: "2026-12-28 12:00:00+07" }, `null, '2026-12-01', '2026-12-30', null, null, null, '2026-12-28 12:00:00+07'`), fx);
    await banding("laporan kursor setengah", "owner", ...lp({ p_outlet: o1, p_awal: "2026-12-01", p_akhir: "2026-12-30", p_cursor_id: B1 }, `'${o1}', '2026-12-01', '2026-12-30', null, null, '${B1}'`), fx);
    await banding("laporan batas depan", "owner", ...lp({ p_outlet: o1, p_awal: "2026-12-01", p_akhir: "2026-12-30", p_batas: "2099-01-01T00:00:00Z" }, `'${o1}', '2026-12-01', '2026-12-30', null, null, null, '2099-01-01T00:00:00Z'`), fx);
    await banding("laporan periode", "owner", ...lp({ p_outlet: o1, p_awal: "2025-01-01", p_akhir: "2026-12-30" }, `'${o1}', '2025-01-01', '2026-12-30'`), fx);
  });
});
