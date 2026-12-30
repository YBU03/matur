// Uji pembanding M2 batch C: void, hapus (tempat sampah), pulihkan, koreksi kanal/metode, data void.
// Memeriksa hasil + seluruh tabel terdampak (transaksi, stok, mutasi_stok, sesi_kas, log). Semua di-ROLLBACK.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 120000;

d("M2 batch C: siklus transaksi (PG vs MySQL)", async () => {
  const TR = await import("../rpc/transaksi");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];
  const dua = (pg: string, my: string, params: unknown[] = []) => ({ pg, my: async (c: PoolConnection) => { await c.query(my, params); } });
  /** Transaksi lunas bermutasi stok: outlet, metode tunai/non, sesi tutup/buka. */
  const cari = async (o: string, metode: "tunai" | "non", sesiTutup: boolean) => (await baris(`SELECT t.id, t.sesi_kas_id FROM transaksi t JOIN sesi_kas s ON s.id = t.sesi_kas_id
      WHERE t.mode = 'asli' AND t.status = 'lunas' AND t.outlet_id = ? AND (s.ditutup_at IS NOT NULL) = ? AND EXISTS (SELECT 1 FROM mutasi_stok m WHERE m.ref_id = t.id)
      AND (SELECT COUNT(*) FROM pembayaran p WHERE p.transaksi_id = t.id) = 1 AND EXISTS (SELECT 1 FROM pembayaran p WHERE p.transaksi_id = t.id AND (p.metode = 'tunai') = ?)
      ORDER BY t.created_at DESC LIMIT 1`, [o, sesiTutup, metode === "tunai"]))[0] as { id: string; sesi_kas_id: string };

  it("void_transaksi", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const vt = (id: string, alasan: string | null) => [`select void_transaksi('${id}', ${lit(alasan)})`, (k: Konteks) => TR.voidTransaksi(k, { p_id: id, p_alasan: alasan })] as const;
    const a = await cari(o1, "tunai", true), b = await cari(o2, "non", false);
    await banding("void owner (sesi tutup)", "owner", ...vt(a.id, "  salah input "), { harusOk: true });
    await banding("void spv sesi tutup ditolak", "spv", ...vt(a.id, "x"));
    await banding("void spv sesi buka", "spv", ...vt(a.id, "salah"), { ...dua(`update sesi_kas set ditutup_at = null where id = '${a.sesi_kas_id}'`, "UPDATE sesi_kas SET ditutup_at = NULL WHERE id = ?", [a.sesi_kas_id]), harusOk: true });
    await banding("void spv o2 sesi buka", "spv", ...vt(b.id, "salah"));
    await banding("void kasir ditolak", "kasir2", ...vt(b.id, "salah"));
    await banding("void admin pusat o2", "adminpusat", ...vt(b.id, "dobel"), { harusOk: true });
    await banding("void tanpa alasan", "owner", ...vt(b.id, "   "));
    const sdh = (await baris("SELECT id FROM transaksi WHERE status = 'void' LIMIT 1"))[0].id as string;
    await banding("void ulang", "owner", ...vt(sdh, "x"));
    await banding("void tidak ada", "owner", ...vt("0d000000-0000-4000-8000-000000000009", "x"));
  });

  it("hapus_transaksi / pulihkan_transaksi", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const ht = (id: string, alasan: string | null) => [`select hapus_transaksi('${id}', ${lit(alasan)})`, (k: Konteks) => TR.hapusTransaksi(k, { p_id: id, p_alasan: alasan })] as const;
    const pt = (id: string) => [`select pulihkan_transaksi('${id}')`, (k: Konteks) => TR.pulihkanTransaksi(k, { p_id: id })] as const;
    const a = await cari(o1, "tunai", true), b = await cari(o2, "tunai", false), c = await cari(o1, "non", true);
    await banding("hapus tunai sesi tutup (kas bergeser)", "finance", ...ht(a.id, "dobel input"), { harusOk: true });
    await banding("hapus tunai sesi buka", "owner", ...ht(b.id, "uji"), { harusOk: true });
    await banding("hapus non tunai", "adminpusat", ...ht(c.id, "uji"), { harusOk: true });
    const v = (await baris("SELECT id FROM transaksi WHERE status = 'void' LIMIT 1"))[0].id as string;
    await banding("hapus transaksi void", "owner", ...ht(v, "bersih"), { harusOk: true });
    await banding("hapus alasan pendek", "owner", ...ht(a.id, " ab "));
    await banding("hapus kasir ditolak", "kasir1", ...ht(a.id, "uji coba"));
    const sampah = (await baris("SELECT id FROM transaksi WHERE status = 'dihapus' LIMIT 1"))[0].id as string;
    await banding("hapus sudah di sampah", "owner", ...ht(sampah, "uji coba"));
    // Pulihkan: siapkan hapus dulu (lewat SQL setara di kedua sisi tidak mungkin untuk stok) → pakai baris dihapus yang ada + skenario status_sebelum
    await banding("pulihkan sampah lama (status_sebelum null → lunas)", "owner", ...pt(sampah), { harusOk: true });
    await banding("pulihkan status_sebelum void", "finance", ...pt(sampah), { ...dua(`update transaksi set status_sebelum = 'void' where id = '${sampah}'`, "UPDATE transaksi SET status_sebelum = 'void' WHERE id = ?", [sampah]), harusOk: true });
    await banding("pulihkan bukan sampah", "owner", ...pt(a.id));
    await banding("pulihkan kasir ditolak", "kasir1", ...pt(sampah));
    // Hapus lalu pulihkan (stok & kas kembali) — siapkan menandai dihapus tanpa menyentuh stok, lalu pulihkan menambah pemakaian kembali
    await banding("pulihkan sesudah tanda hapus (sesi tutup)", "owner", ...pt(a.id), { ...dua(`update transaksi set status_sebelum = status, status = 'dihapus', dihapus_at = now() where id = '${a.id}'`,
      "UPDATE transaksi SET status_sebelum = status, status = 'dihapus', dihapus_at = UTC_TIMESTAMP(6) WHERE id = ?", [a.id]), harusOk: true });
  });

  it("koreksi_transaksi", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const kt = (id: string, kanal: string | null, metode: string | null, alasan: string | null) => [`select koreksi_transaksi('${id}', ${lit(kanal)}, ${lit(metode)}, ${lit(alasan)})`,
      (k: Konteks) => TR.koreksiTransaksi(k, { p_id: id, p_kanal: kanal, p_metode: metode, p_alasan: alasan })] as const;
    const a = await cari(o1, "tunai", true), b = await cari(o1, "non", true), c = await cari(o2, "tunai", false);
    await banding("tunai → qris (sesi tutup)", "finance", ...kt(a.id, null, "qris", "salah metode"), { harusOk: true });
    await banding("qris → tunai (sesi tutup)", "owner", ...kt(b.id, null, "tunai", "salah metode"), { harusOk: true });
    await banding("qris → debit", "owner", ...kt(b.id, "gofood", "debit", "salah"), { harusOk: true });
    await banding("hanya kanal", "adminpusat", ...kt(c.id, "grabfood", null, "salah kanal"), { harusOk: true });
    await banding("metode sama", "owner", ...kt(c.id, "langsung", "tunai", "cek"), { harusOk: true });
    await banding("enum salah", "owner", ...kt(c.id, "warung", null, "cek"));
    await banding("alasan pendek", "owner", ...kt(c.id, null, "qris", "ok"));
    await banding("kasir ditolak", "kasir2", ...kt(c.id, null, "qris", "cek ulang"));
    const multi = (await baris("SELECT transaksi_id id FROM pembayaran GROUP BY transaksi_id HAVING COUNT(*) > 1 LIMIT 1"))[0]?.id as string | undefined;
    if (multi) await banding("multi pembayaran", "owner", ...kt(multi, null, "qris", "cek ulang"));
    const v = (await baris("SELECT id FROM transaksi WHERE status = 'void' LIMIT 1"))[0].id as string;
    await banding("transaksi void", "owner", ...kt(v, "gofood", null, "cek ulang"));
  });

  it("data_void", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const dv = (o: string | null, dari: string | null, sampai: string | null, id: string | null) => [`select data_void(${lit(o)}, ${lit(dari)}, ${lit(sampai)}, ${lit(id)})`,
      (k: Konteks) => TR.dataVoid(k, { p_outlet: o, p_dari: dari, p_sampai: sampai, p_id: id })] as const;
    const vs = (await baris("SELECT id FROM transaksi WHERE status = 'void' AND mode = 'asli' ORDER BY id LIMIT 6")).map((r) => r.id as string);
    const isi = dua(`update transaksi set void_at = case id ${vs.map((x, i) => `when '${x}' then timestamptz '2026-12-0${i + 1} 16:59:59+00'`).join(" ")} end, void_nama = case when id = '${vs[0]}' then 'Rina' else void_nama end where id in (${vs.map((x) => `'${x}'`).join(",")})`,
      `UPDATE transaksi SET void_at = CASE id ${vs.map((x, i) => `WHEN '${x}' THEN '2026-12-0${i + 1} 16:59:59'`).join(" ")} END, void_nama = IF(id = ?, 'Rina', void_nama) WHERE id IN (${vs.map(() => "?").join(",")})`, [vs[0], ...vs]);
    for (const s of ["owner", "finance", "spv", "kasir1", "tablet", "mitra"]) await banding(`void semua ${s}`, s, ...dv(null, "2026-12-01", "2026-12-04", null), isi);
    await banding("void o1", "owner", ...dv(o1, "2026-11-01", "2026-12-31", null), isi);
    await banding("void per id", "owner", ...dv(null, "2026-01-01", "2026-01-01", vs[0]), isi);
    await banding("rentang > 367", "owner", ...dv(null, "2025-01-01", "2026-12-31", null));
    await banding("rentang terbalik", "owner", ...dv(null, "2026-12-02", "2026-12-01", null));
    await banding("tanpa tanggal", "owner", ...dv(null, null, "2026-12-01", null));
  });
});
