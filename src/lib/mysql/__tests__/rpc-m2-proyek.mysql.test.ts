// Uji pembanding M2 batch H: pembayaran nota belanja proyek (catat, retry idempoten, koreksi satu/semua).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 180000;
const NB = "0d000000-0000-4000-8000-0000000000c9", P1 = "0d000000-0000-4000-8000-0000000000ca", P2 = "0d000000-0000-4000-8000-0000000000cb", PB = "0d000000-0000-4000-8000-0000000000cc";
const VERSI = "2026-12-10T01:02:03.456789+00:00";

d("M2 batch H: pembayaran belanja proyek (PG vs MySQL)", async () => {
  const PY = await import("../rpc/proyek");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("bayar & koreksi", { timeout: T }, async () => {
    const { banding, id } = u;
    const pr = ((await u.p.query<RowDataPacket[]>("SELECT id FROM proyek WHERE deleted_at IS NULL LIMIT 1"))[0][0]).id as string;
    const nota = (aktif = true) => ({
      pg: `insert into belanja_proyek(id, proyek_id, tanggal, toko, penanggung_jawab, total, dibuat_oleh, nama_pencatat, permintaan_awal, created_at, updated_at) values ('${NB}', '${pr}', '2026-12-10', 'Toko Uji', 'PJ', 100000, '${id.owner}', 'Owner', '{}', '2026-12-10 01:00:00+00', '2026-12-10 01:02:03.456789+00');
        insert into belanja_proyek_bayar(id, belanja_id, tanggal, jumlah, sumber, metode, catatan, dibuat_oleh, nama_pencatat, created_at) values ('${P1}', '${NB}', '2026-12-11', 20000, 'dana_proyek', 'tunai', 'dp', '${id.owner}', 'Owner', '2026-12-11 00:00:00+00')${aktif ? "" : ` ;update belanja_proyek_bayar set batal_at = '2026-12-12 00:00:00+00', alasan_batal = 'salah catat', dibatalkan_oleh = '${id.owner}', nama_pembatal = 'Owner' where id = '${P1}'`};
        insert into belanja_proyek_bayar(id, belanja_id, tanggal, jumlah, sumber, metode, dibuat_oleh, nama_pencatat, created_at, batal_at, alasan_batal, dibatalkan_oleh, nama_pembatal) values ('${P2}', '${NB}', '2026-12-11', 5000, 'dana_proyek', 'tunai', '${id.owner}', 'Owner', '2026-12-11 00:00:00+00', '2026-12-12 00:00:00+00', 'salah catat', '${id.adminpusat}', 'Admin')`,
      my: async (c: PoolConnection) => {
        await c.query(`INSERT INTO belanja_proyek (id, proyek_id, tanggal, toko, penanggung_jawab, total, dibuat_oleh, nama_pencatat, permintaan_awal, created_at, updated_at) VALUES (?, ?, '2026-12-10', 'Toko Uji', 'PJ', 100000, ?, 'Owner', '{}', '2026-12-10 01:00:00', '2026-12-10 01:02:03.456789')`, [NB, pr, id.owner]);
        await c.query(`INSERT INTO belanja_proyek_bayar (id, belanja_id, tanggal, jumlah, sumber, metode, catatan, dibuat_oleh, nama_pencatat, created_at) VALUES (?, ?, '2026-12-11', 20000, 'dana_proyek', 'tunai', 'dp', ?, 'Owner', '2026-12-11 00:00:00')`, [P1, NB, id.owner]);
        if (!aktif) await c.query("UPDATE belanja_proyek_bayar SET batal_at = '2026-12-12 00:00:00', alasan_batal = 'salah catat', dibatalkan_oleh = ?, nama_pembatal = 'Owner' WHERE id = ?", [id.owner, P1]);
        await c.query(`INSERT INTO belanja_proyek_bayar (id, belanja_id, tanggal, jumlah, sumber, metode, dibuat_oleh, nama_pencatat, created_at, batal_at, alasan_batal, dibatalkan_oleh, nama_pembatal) VALUES (?, ?, '2026-12-11', 5000, 'dana_proyek', 'tunai', ?, 'Owner', '2026-12-11 00:00:00', '2026-12-12 00:00:00', 'salah catat', ?, 'Admin')`, [P2, NB, id.owner, id.adminpusat]);
      },
    });
    const by = (pid: string, versi: string | null, data: object) => [`select bayar_belanja_proyek('${pid}', '${NB}', ${lit(versi)}, ${lit(data)})`,
      (k: Konteks) => PY.bayarBelanjaProyek(k, { p_id: pid, p_belanja: NB, p_versi: versi, p_data: data as never })] as const;
    const kr = (pid: string | null, versi: string | null, alasan: string) => [`select koreksi_bayar_belanja_proyek(${lit(pid)}, '${NB}', ${lit(versi)}, ${lit(alasan)})`,
      (k: Konteks) => PY.koreksiBayarBelanjaProyek(k, { p_id: pid, p_belanja: NB, p_versi: versi, p_alasan: alasan })] as const;
    const data = { tanggal: "2026-12-15", jumlah: 30000, sumber: "talangan_pusat", metode: "transfer", catatan: "pelunasan sebagian" };
    await banding("bayar baru", "owner", ...by(PB, VERSI, data), { ...nota(), harusOk: true });
    await banding("bayar catatan kosong", "adminpusat", ...by(PB, VERSI, { ...data, catatan: "" }), { ...nota(), harusOk: true });
    await banding("retry idempoten (versi basi)", "owner", ...by(P1, "2020-01-01T00:00:00Z", { tanggal: "2026-12-11", jumlah: 20000, sumber: "dana_proyek", metode: "tunai", catatan: "dp" }), { ...nota(), harusOk: true });
    await banding("versi basi", "owner", ...by(PB, "2020-01-01T00:00:00Z", data), nota());
    await banding("melebihi sisa", "owner", ...by(PB, VERSI, { ...data, jumlah: 80001 }), nota());
    await banding("sebelum tanggal nota", "owner", ...by(PB, VERSI, { ...data, tanggal: "2026-12-01" }), nota());
    await banding("nominal kosong", "owner", ...by(PB, VERSI, { ...data, jumlah: null }), nota());
    await banding("sumber salah (CHECK)", "owner", ...by(PB, VERSI, { ...data, sumber: "kas" }), nota());
    await banding("id sudah dikoreksi", "owner", ...by(P2, VERSI, data), nota());
    await banding("finance ditolak", "finance", ...by(PB, VERSI, data), nota());
    await banding("koreksi satu", "owner", ...kr(P1, VERSI, "  salah nominal  "), { ...nota(), harusOk: true });
    await banding("koreksi semua", "adminpusat", ...kr(null, VERSI, "batal semua"), { ...nota(), harusOk: true });
    await banding("koreksi ulang idempoten", "owner", ...kr(P1, "2020-01-01T00:00:00Z", "salah catat"), { ...nota(false), harusOk: true });
    await banding("koreksi semua sudah kosong (idempoten)", "owner", ...kr(null, VERSI, "salah catat"), { ...nota(false), harusOk: true });
    await banding("koreksi semua sudah kosong", "adminpusat", ...kr(null, VERSI, "lain alasan"), nota(false));
    await banding("koreksi oleh lain", "adminpusat", ...kr(P1, VERSI, "salah catat"), nota(false));
    await banding("koreksi alasan pendek", "owner", ...kr(P1, VERSI, " abc "), nota());
    await banding("koreksi tak ada", "owner", ...kr(PB, VERSI, "salah catat"), nota());
    await banding("koreksi versi basi", "owner", ...kr(P1, "2020-01-01T00:00:00Z", "salah nominal"), nota());
  });
});
