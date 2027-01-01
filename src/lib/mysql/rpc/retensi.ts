// M5d: retensi foto absensi & tugas terjadwal (pg_cron) — port kosongkan_sampah, tutup_kas_otomatis,
// antrean_foto_absen_bersih, foto_absen_siapkan_hapus, foto_absen_selesaikan_hapus, retensi_absen_internal.otorisasi.
import { randomUUID, timingSafeEqual } from "node:crypto";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog } from "./umum";
import { hapus, sisip, ubah } from "./tulis";
import { bacaRahasiaNama } from "../rahasia";

/** retensi_absen_internal.layak(created_at) sebagai ekspresi SQL (kolom `kol`). */
export const SQL_LAYAK = (kol: string) => `EXISTS (SELECT 1 FROM retensi_absen_internal__pengaturan r WHERE r.id AND ${kol} < UTC_TIMESTAMP(6) - INTERVAL r.hari DAY
  AND (r.jadwal = 'harian' OR DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR) >= LAST_DAY(UTC_TIMESTAMP() + INTERVAL 7 HOUR) - INTERVAL 7 DAY))`;

/** retensi_absen_internal.otorisasi(otomatis, kunci) */
async function otorisasi(k: Konteks, otomatis: boolean, kunci: string | null | undefined) {
  if (otomatis) {
    const rahasia = k.layanan && kunci?.length === 64 ? await bacaRahasiaNama(k.c, "retensi_foto_absen_secret") : null;
    if (!rahasia || rahasia.length !== 64 || !timingSafeEqual(Buffer.from(rahasia), Buffer.from(kunci!))) throw new GalatRpc("Tidak diizinkan");
  } else if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Tidak diizinkan");
}

/** antrean_foto_absen_bersih(p_kunci) */
export async function antreanFotoAbsenBersih(k: Konteks, a: { p_kunci: string | null }) {
  await otorisasi(k, true, a.p_kunci);
  return (await q(k, `SELECT name FROM storage__objects o WHERE bucket_id = 'absensi' AND ${SQL_LAYAK("o.created_at")} ORDER BY BINARY created_at, BINARY name LIMIT 100`)).map((r) => r.name as string);
}

/** foto_absen_siapkan_hapus(p_paths, p_otomatis, p_kunci) */
export async function fotoAbsenSiapkanHapus(k: Konteks, a: { p_paths: string[] | null; p_otomatis?: boolean | null; p_kunci?: string | null }) {
  const oto = a.p_otomatis ?? false;
  await otorisasi(k, oto, a.p_kunci);
  const paths = a.p_paths ?? [];
  if (paths.length < 1 || paths.length > 100) throw new GalatRpc("Pilih 1–100 foto");
  const rows = await q(k, `SELECT name, COALESCE(ukuran, CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.size')) AS SIGNED), 0) bytes, created_at FROM storage__objects o
    WHERE bucket_id = 'absensi' AND BINARY name IN (?) ${oto ? `AND ${SQL_LAYAK("o.created_at")}` : ""} ORDER BY created_at, BINARY name`, [paths]);
  const files = rows.map((r) => ({ path: r.name, bytes: Number(r.bytes), created_at: `${String(r.created_at).replace(" ", "T")}+00:00` }));
  if (!files.length) return { id: null, files: [] };
  const id = randomUUID();
  await catatLog(k, "hapus_foto_absen_dimulai", "storage.absensi", id, null, { status: "menunggu", otomatis: oto, jumlah: files.length, files });
  return { id, files };
}

/** foto_absen_selesaikan_hapus(p_id, p_berhasil, p_kunci) */
export async function fotoAbsenSelesaikanHapus(k: Konteks, a: { p_id: string | null; p_berhasil: boolean | null; p_kunci?: string | null }) {
  const l = await satu(k, "SELECT nilai_baru FROM log_aktivitas WHERE entitas = 'storage.absensi' AND entitas_id = ? AND (pengguna_id <=> ? OR pengguna_id IS NULL) LIMIT 1", [a.p_id, k.uid]);
  if (!l) throw new GalatRpc("Proses tidak ditemukan");
  const nb = typeof l.nilai_baru === "string" ? JSON.parse(l.nilai_baru) : (l.nilai_baru as Record<string, unknown>);
  await otorisasi(k, nb?.otomatis === true, a.p_kunci);
  const ok = a.p_berhasil === true;
  await k.c.query(`UPDATE log_aktivitas SET aksi = ?, nilai_baru = JSON_SET(nilai_baru, '$.status', ?, '$.selesai_at', ?) WHERE entitas = 'storage.absensi' AND entitas_id = ?`,
    [ok ? "hapus_foto_absen" : "hapus_foto_absen_gagal", ok ? "selesai" : "gagal", new Date().toISOString().replace("Z", "+00:00"), a.p_id]);
  return null;
}

/** kosongkan_sampah(): hapus permanen arsip > 30 hari; tabel yang masih dirujuk dilewati utuh (savepoint per tabel). */
export async function kosongkanSampah(k: Konteks) {
  for (const t of ["resep", "varian", "menu", "kategori_menu", "bahan", "supplier", "karyawan", "perjanjian", "mitra", "outlet"]) {
    await k.c.query("SAVEPOINT sampah");
    try { await hapus(k, t, "deleted_at < UTC_TIMESTAMP(6) - INTERVAL 30 DAY", []); await k.c.query("RELEASE SAVEPOINT sampah"); }
    catch (e) {
      await k.c.query("ROLLBACK TO SAVEPOINT sampah");
      if ((e as { errno?: number }).errno !== 1451) throw e; // ER_ROW_IS_REFERENCED_2 = foreign_key_violation
    }
  }
  return null;
}

const rupiah = (n: number) => Math.abs(n).toLocaleString("en-US").replace(/^/, n < 0 ? "-" : "");
/** tutup_kas_otomatis(): tutup shift POS tim yang lewat hari tanpa ditutup kasir. */
export async function tutupKasOtomatis(k: Konteks) {
  let n = 0;
  const sesi = await q(k, `SELECT * FROM sesi_kas s WHERE mode = 'asli' AND pos_tim AND ditutup_at IS NULL AND UTC_TIMESTAMP(6) > batas_at
      AND COALESCE(tanggal_shift, DATE(dibuka_at + INTERVAL 7 HOUR)) < DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)
      AND NOT EXISTS (SELECT 1 FROM matur_internal__pos_izin i WHERE i.sesi_id = s.id AND i.ditarik_at IS NULL AND i.sampai_at > UTC_TIMESTAMP(6))
    ORDER BY id FOR UPDATE SKIP LOCKED`);
  for (const s of sesi) {
    const a = (await satu(k, `SELECT COALESCE(SUM(IF(p.metode = 'tunai', p.nominal, 0)), 0) tunai, COALESCE(SUM(IF(p.metode <> 'tunai', p.nominal, 0)), 0) non_tunai, COUNT(DISTINCT t.id) transaksi
      FROM transaksi t JOIN pembayaran p ON p.transaksi_id = t.id WHERE t.sesi_kas_id = ? AND t.status = 'lunas'`, [s.id]))!;
    const laci = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) x FROM biaya_outlet WHERE sesi_kas_id = ? AND sumber = 'laci' AND deleted_at IS NULL", [s.id]))!.x);
    const keluar = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) x FROM pos_kas_keluar WHERE sesi_id = ?", [s.id]))!.x);
    const modal = s.modal_laci == null ? null : Number(s.modal_laci);
    const seharusnya = modal == null ? null : modal + Number(a.tunai) - laci - keluar;
    const h = { modal, tunai: Number(a.tunai), non_tunai: Number(a.non_tunai), transaksi: Number(a.transaksi), laci, keluar, seharusnya };
    await ubah({ ...k, biayaFinal: true }, "sesi_kas", "id = ?", [s.id], {
      ditutup_at: new Date().toISOString().replace("T", " ").replace("Z", ""), ditutup_oleh: null, tutup_otomatis: 1, fisik_akhir: null,
      kas_seharusnya: seharusnya, seharusnya: seharusnya == null || modal == null ? null : seharusnya - modal, setoran: null, selisih: null, rekap_status: "final",
      catatan_tutup: "Ditutup otomatis oleh sistem: shift tidak ditutup sampai berganti hari. Uang fisik belum dihitung.",
    });
    await k.c.query("UPDATE matur_internal__pos_izin SET ditarik_at = COALESCE(ditarik_at, UTC_TIMESTAMP(6)) WHERE sesi_id = ?", [s.id]);
    await k.c.query("UPDATE pos_serah_terima SET selesai_at = UTC_TIMESTAMP(6) WHERE sesi_id = ? AND selesai_at IS NULL", [s.id]);
    await catatLog({ ...k, uid: null }, "tutup_kas_otomatis", "sesi_kas", String(s.id), null, h);
    const nama = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [s.outlet_id]))?.nama;
    const isi = nama == null || seharusnya == null ? null : `${nama} · shift ${s.tanggal_shift ?? ""} tidak ditutup kasir. Hitung uang di laci (seharusnya Rp ${seharusnya == null ? "" : rupiah(seharusnya)}) lalu isi di menu Akses Kasir POS Outlet.`;
    for (const u of await q(k, `SELECT DISTINCT u.id FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif' AND NOT u.akun_tablet
        WHERE t.peran = 'owner' OR (t.peran = 'spv' AND t.outlet_id = ?) OR (t.peran = 'admin_gudang' AND (t.outlet_id IS NULL OR t.outlet_id = ?)) ORDER BY u.id`, [s.outlet_id, s.outlet_id]))
      await sisip(k, "notifikasi", { pengguna_id: u.id, judul: "⚠️ Kas POS ditutup otomatis", isi, tautan: "/pengaturan/pos#riwayat-kas" });
    n++;
  }
  return n;
}
