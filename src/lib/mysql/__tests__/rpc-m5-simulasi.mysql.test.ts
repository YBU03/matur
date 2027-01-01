// Uji M5b-4: hapus_data_simulasi dibandingkan identik dengan PG; isi_data_simulasi (acak) diuji strukturnya.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 900000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000010${String(n).padStart(2, "0")}`;

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0")); },
  };
}

d("M5b-4: data simulasi", async () => {
  const R = await import("../rpc/index");
  const db = await import("../db");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}::uuid`).join(", ")})`, (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("hapus (identik PG)", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const BAHAN = "9d94ae4d-a1f4-4064-a108-042a0e28694e";
    const fx = fixture([
      ...["transaksi", "sesi_kas", "biaya_outlet"].map((t) => `update ${t} set outlet_id = '${u.o2}' where outlet_id = '${o1}' and mode = 'simulasi'`),
      `insert into sesi_kas(id, mode, outlet_id, kasir_id, nama_kasir, dibuka_at, ditutup_at, modal_laci) values ('${ID(1)}', 'simulasi', '${o1}', '${id.kasir1}', 'K', '2026-12-01 01:00:00', '2026-12-01 08:00:00', 200000)`,
      `insert into transaksi(id, mode, outlet_id, sesi_kas_id, nomor, kanal, tipe, subtotal, total, status, status_pesanan, client_id) values ('${ID(2)}', 'simulasi', '${o1}', '${ID(1)}', 1, 'langsung', 'dine_in', 1000, 1000, 'lunas', 'diambil', '${ID(3)}')`,
      `insert into item_transaksi(id, transaksi_id, menu_id, nama, qty, harga) values ('${ID(4)}', '${ID(2)}', '6378c1af-6718-42a9-98b0-9f0f1e461eec', 'Kopi', 1, 1000)`,
      `insert into pembayaran(id, transaksi_id, metode, nominal) values ('${ID(5)}', '${ID(2)}', 'tunai', 1000)`,
      `insert into biaya_outlet(id, mode, outlet_id, tanggal, kategori_id, jumlah, keterangan, sumber, sesi_kas_id) values ('${ID(6)}', 'simulasi', '${o1}', '2026-12-01', 'd9d33f1a-abb3-4cc6-a7e5-d2ee5da17a2c', 5000, 'Es', 'laci', '${ID(1)}')`,
      `insert into penjualan_manual(id, mode, outlet_id, tanggal, kanal, jenis, jumlah, nama_pembuat) values ('${ID(7)}', 'simulasi', '${o1}', '2026-12-01', 'gofood', 'platform', 800, 'Simulasi')`,
      `insert into produk_keluar(id, mode, outlet_id, tanggal, jenis, penerima, items, total_hpp, nilai_jual, nama_pembuat) values ('${ID(8)}', 'simulasi', '${o1}', '2026-12-01', 'endorse', 'x', '[]', 0, 0, 'Simulasi')`,
      `insert into mutasi_stok(id, mode, outlet_id, bahan_id, jumlah, jenis) values ('${ID(9)}', 'simulasi', '${o1}', '${BAHAN}', 8, 'opname')`,
      `insert into stok(id, mode, outlet_id, bahan_id, jumlah) values ('${ID(10)}', 'simulasi', '${o1}', '${BAHAN}', 8)`,
    ]);
    await banding("hapus simulasi", "owner", ...rpc("hapus_data_simulasi", { p_outlet: o1 }), { ...fx, harusOk: true });
    await banding("hapus simulasi bukan owner", "adminpusat", ...rpc("hapus_data_simulasi", { p_outlet: o1 }), fx);
    await banding("isi simulasi bukan owner", "adminpusat", ...rpc("isi_data_simulasi", { p_outlet: o1 }), fx);
    await banding("isi simulasi tanpa kasir", "owner", ...rpc("isi_data_simulasi", { p_outlet: "0e000000-0000-4000-8000-000000001099" }), {});
  });

  it("isi (struktur)", { timeout: T }, async () => {
    const { id, o1 } = u;
    await db.denganPengguna(id.owner, async (c) => {
      await c.beginTransaction();
      try {
        // data uji acak punya draft/tagihan yang menunjuk transaksi simulasi o1 (FK tanpa CASCADE, PG juga menolak): pindahkan dulu
        for (const t of ["transaksi", "sesi_kas", "biaya_outlet"]) await c.query(`UPDATE ${t} SET outlet_id = ? WHERE outlet_id = ? AND mode = 'simulasi'`, [u.o2, o1]);
        const angka = async (sql: string) => Number(((await c.query<RowDataPacket[]>(sql, [o1]))[0][0] as RowDataPacket).n);
        const h = (await R.panggilRpc({ c, uid: id.owner }, "isi_data_simulasi", { p_outlet: o1 })) as { hari: number; transaksi: number };
        const kini = new Date(Date.now() + 7 * 3600000);
        expect(h.hari).toBe(kini.getUTCDate());
        expect(h.transaksi).toBe(await angka("SELECT COUNT(*) n FROM transaksi WHERE outlet_id = ? AND mode = 'simulasi'"));
        expect(await angka("SELECT COUNT(*) n FROM sesi_kas WHERE outlet_id = ? AND mode = 'simulasi'")).toBe(2 * h.hari - 1);
        expect(await angka(`SELECT COUNT(*) n FROM transaksi t WHERE t.outlet_id = ? AND t.mode = 'simulasi'
          AND t.subtotal <> (SELECT SUM(qty * harga) FROM item_transaksi WHERE transaksi_id = t.id)`)).toBe(0);
        expect(await angka(`SELECT COUNT(*) n FROM transaksi t JOIN pembayaran p ON p.transaksi_id = t.id WHERE t.outlet_id = ? AND t.mode = 'simulasi' AND p.nominal <> t.total`)).toBe(0);
        expect(await angka(`SELECT COUNT(*) n FROM stok s WHERE s.outlet_id = ? AND s.mode = 'simulasi'
          AND s.jumlah <> (SELECT SUM(jumlah) FROM mutasi_stok m WHERE m.mode = 'simulasi' AND m.outlet_id = s.outlet_id AND m.bahan_id = s.bahan_id)`)).toBe(0);
        expect(await angka(`SELECT COUNT(*) n FROM sesi_kas s WHERE s.outlet_id = ? AND s.mode = 'simulasi' AND s.seharusnya <>
          (SELECT COALESCE(SUM(p.nominal), 0) FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id WHERE t.sesi_kas_id = s.id AND p.metode = 'tunai')
          - (SELECT COALESCE(SUM(jumlah), 0) FROM biaya_outlet b WHERE b.sesi_kas_id = s.id AND b.sumber = 'laci')`)).toBe(0);
        expect(await angka("SELECT COUNT(*) n FROM biaya_outlet WHERE outlet_id = ? AND mode = 'simulasi' AND sumber = 'laci' AND sesi_kas_id IS NULL")).toBe(0);
        expect(await angka("SELECT COUNT(*) n FROM transaksi WHERE outlet_id = ? AND mode = 'asli' AND created_at > NOW() - INTERVAL 1 MINUTE")).toBe(0);
        // dua kali: isi ulang menghapus data lama dulu
        const h2 = (await R.panggilRpc({ c, uid: id.owner }, "isi_data_simulasi", { p_outlet: o1 })) as { hari: number; transaksi: number };
        expect(await angka("SELECT COUNT(*) n FROM transaksi WHERE outlet_id = ? AND mode = 'simulasi'")).toBe(h2.transaksi);
        await R.panggilRpc({ c, uid: id.owner }, "hapus_data_simulasi", { p_outlet: o1 });
        for (const t of ["transaksi", "sesi_kas", "biaya_outlet", "mutasi_stok", "stok", "penjualan_manual", "produk_keluar"])
          expect(await angka(`SELECT COUNT(*) n FROM ${t} WHERE outlet_id = ? AND mode = 'simulasi'`), t).toBe(0);
      } finally { await c.rollback(); }
    });
  });
});
