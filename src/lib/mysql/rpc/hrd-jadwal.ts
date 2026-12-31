// M5a-2: pengaturan SDM, status staf, terbit jadwal, daftar staf/jadwal, retensi foto absen.
import { GalatRpc, hariIniWib, q, satu, tambahHari, type Konteks } from "./dasar";
import { bolehOutlet, kelolaSdm, pengelolaStaf, punyaPeran, stafOutlet } from "./izin";
import { catatLog, urutNama, waktuPgJson } from "./umum";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const tgl = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const nama = (x: unknown, y: unknown) => (x == null ? (y == null ? 0 : 1) : y == null ? -1 : urutNama(String(x), String(y)));
/** awal minggu ISO (Senin) */
const senin = (t: string) => tambahHari(t, -((new Date(t + "T00:00:00Z").getUTCDay() + 6) % 7));
const ddmm = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}`;
/** a BETWEEN lo AND hi dengan logika tiga nilai PostgreSQL (null = tak diketahui) */
const diLuar = (v: number | null, lo: number, hi: number) => (v == null ? null : v < lo || v > hi);
const atauPg = (...x: (boolean | null)[]) => (x.some((v) => v === true) ? true : x.some((v) => v == null) ? null : false);

/** atur_sdm(p_toleransi, p_jatah, p_izin_min, p_libur_dibuka) */
export async function aturSdm(k: Konteks, a: { p_toleransi: number | null; p_jatah: number | null; p_izin_min: number | null; p_libur_dibuka: boolean | null }) {
  if (!(await punyaPeran(k, ["owner", "hrd"]))) throw new GalatRpc("Hanya Owner/HRD");
  if (atauPg(diLuar(a.p_toleransi, 0, 120), diLuar(a.p_jatah, 0, 6), diLuar(a.p_izin_min, 0, 30)) === true) throw new GalatRpc("Nilai pengaturan tidak valid");
  await ubah(k, "perusahaan", "id IS NOT NULL", [], { toleransi_telat_menit: a.p_toleransi, jatah_libur_default: a.p_jatah, izin_min_hari: a.p_izin_min,
    libur_mingguan_dibuka: a.p_libur_dibuka == null ? null : a.p_libur_dibuka ? 1 : 0 });
  return null;
}

/** atur_status_staf(p_uid, p_status) */
export async function aturStatusStaf(k: Konteks, a: { p_uid: string | null; p_status: string | null }) {
  if (a.p_status != null && !["aktif", "nonaktif"].includes(a.p_status)) throw new GalatRpc("Status tidak valid");
  if (a.p_uid != null && a.p_uid === k.uid) throw new GalatRpc("Tidak bisa mengubah status akun sendiri");
  if (!((await pengelolaStaf(k)) && a.p_uid != null && (await stafOutlet(k, a.p_uid)))) throw new GalatRpc("Hanya untuk akun kasir/barista");
  await ubah(k, "pengguna", "id = ? AND status IN ('aktif','nonaktif')", [a.p_uid], { status: a.p_status });
  return null;
}

/** terbitkan_jadwal(p_outlet, p_dari, p_sampai) → jumlah jadwal terbit */
export async function terbitkanJadwal(k: Konteks, a: { p_outlet: string | null; p_dari: string | null; p_sampai: string | null }) {
  if (!(await kelolaSdm(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  const rows = await ubah(k, "jadwal_shift", "outlet_id = ? AND status = 'draft' AND tanggal BETWEEN ? AND ?", [a.p_outlet, a.p_dari, a.p_sampai], { status: "terbit" });
  const per = new Map<string, string[]>();
  for (const r of rows) { const x = per.get(String(r.pengguna_id)) ?? []; x.push(tgl(r.tanggal)!); per.set(String(r.pengguna_id), x); }
  for (const [u, ts] of per) {
    ts.sort();
    const akhir = ts[ts.length - 1];
    await sisip(k, "notifikasi", { pengguna_id: u, judul: "Jadwal baru terbit", isi: `${ts.length} shift baru antara ${ddmm(ts[0])} s.d. ${ddmm(akhir)}-${akhir.slice(0, 4)}. Cek kalender Anda.`, tautan: "/karyawan/jadwal" });
  }
  return rows.length;
}

/** staf_jadwal(p_outlet) — RETURNS TABLE(id, nama, peran, jatah_libur) */
export async function stafJadwal(k: Konteks, a: { p_outlet: string | null }) {
  if (!((await bolehOutlet(k, a.p_outlet)) || (await kelolaSdm(k, a.p_outlet)))) return [];
  const def = (await satu(k, "SELECT jatah_libur_default j FROM perusahaan LIMIT 1"))?.j;
  const r = await q(k, `SELECT u.id, u.nama, u.jatah_libur, CAST(t.peran AS CHAR) peran FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif'
    WHERE t.outlet_id = ? AND t.peran IN ('kasir','barista','spv')`, [a.p_outlet]);
  const g = new Map<string, { id: string; nama: string; jatah: unknown; peran: Set<string> }>();
  for (const x of r) { const s = g.get(String(x.id)) ?? { id: String(x.id), nama: x.nama, jatah: x.jatah_libur, peran: new Set<string>() }; s.peran.add(String(x.peran)); g.set(s.id, s); }
  return [...g.values()].sort((x, y) => nama(x.nama, y.nama))
    .map((s) => ({ id: s.id, nama: s.nama, peran: [...s.peran].sort(urutNama).join(","), jatah_libur: s.jatah != null ? Number(s.jatah) : def != null ? Number(def) : 1 }));
}

/** id_staf_outlet() — SETOF uuid */
export async function idStafOutlet(k: Konteks) {
  if (!((await pengelolaStaf(k)) || (await punyaPeran(k, ["owner", "admin_pusat"])))) return [];
  const ids = (await q(k, "SELECT DISTINCT pengguna_id FROM penugasan")).map((x) => String(x.pengguna_id));
  const out: string[] = [];
  for (const u of ids) if (await stafOutlet(k, u)) out.push(u);
  return out;
}

/** jadwal_marketing_hari_ini() */
export async function jadwalMarketingHariIni(k: Konteks) {
  const akses = (await punyaPeran(k, ["owner", "admin_pusat"])) || Boolean(k.uid && (await satu(k, "SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id WHERE t.pengguna_id = ? AND t.peran = 'marketing' AND t.outlet_id IS NULL AND u.status = 'aktif'", [k.uid])));
  if (!akses) throw new GalatRpc("Hanya Marketing/Owner/Admin Pusat");
  const hari = hariIniWib();
  const outlets = (await q(k, "SELECT id, nama FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL")).sort((x, y) => nama(x.nama, y.nama)).map((o) => ({ id: o.id, nama: o.nama }));
  const j = await q(k, `SELECT j.id, o.id outlet_id, o.nama outlet, u.nama, j.posisi, s.nama shift, TIME_FORMAT(s.jam_mulai, '%H:%i:%s') jam_mulai, TIME_FORMAT(s.jam_selesai, '%H:%i:%s') jam_selesai,
      (SELECT kk.jabatan FROM karyawan kk WHERE kk.pengguna_id = u.id AND kk.outlet_id = o.id AND kk.mode = 'asli' AND kk.deleted_at IS NULL ORDER BY kk.id LIMIT 1) jabatan
    FROM jadwal_shift j JOIN shift_outlet s ON s.id = j.shift_id AND s.outlet_id = j.outlet_id JOIN outlet o ON o.id = j.outlet_id JOIN pengguna u ON u.id = j.pengguna_id
    WHERE j.tanggal = ? AND j.status = 'terbit' AND o.mode = 'asli' AND o.deleted_at IS NULL AND u.status = 'aktif'`, [hari]);
  j.sort((x, y) => nama(x.outlet, y.outlet) || String(x.jam_mulai).localeCompare(String(y.jam_mulai)) || nama(x.nama, y.nama));
  return { tanggal: hari, outlets, jadwal: j.map((x) => ({ id: x.id, outlet_id: x.outlet_id, outlet: x.outlet, nama: x.nama, jabatan: x.jabatan ?? null, posisi: x.posisi ?? null, shift: x.shift, jam_mulai: x.jam_mulai, jam_selesai: x.jam_selesai })) };
}

/** jadwal_mitra_mingguan(p_awal) → mitra_dashboard_internal.jadwal */
export async function jadwalMitraMingguan(k: Konteks, a: { p_awal: string | null }) {
  const awal = senin(a.p_awal ?? hariIniWib());
  if (k.uid == null || !(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid]))) return { outlets: [], jadwal: [], aktif: [] };
  if (awal < "1900-01-01" || awal > "2200-12-31") throw new GalatRpc("Minggu tidak valid");
  const akhir = tambahHari(awal, 6);
  const milik = (await q(k, "SELECT o.id, o.nama FROM outlet o WHERE o.deleted_at IS NULL AND o.mode = 'asli' AND EXISTS (SELECT 1 FROM penugasan m WHERE m.pengguna_id = ? AND m.peran = 'mitra' AND m.outlet_id = o.id)", [k.uid]))
    .sort((x, y) => nama(x.nama, y.nama));
  const ids = milik.map((o) => String(o.id));
  if (!ids.length) return { outlets: [], jadwal: [], aktif: [] };
  const baris = [
    ...(await q(k, `SELECT j.id, j.outlet_id, j.tanggal, u.nama, s.nama shift, TIME_FORMAT(s.jam_mulai, '%H:%i:%s') mulai, TIME_FORMAT(s.jam_selesai, '%H:%i:%s') selesai, a.masuk_at, a.pulang_at, COALESCE(a.telat_menit, 0) telat_menit, COALESCE(a.status, 'jadwal') status
      FROM jadwal_shift j JOIN pengguna u ON u.id = j.pengguna_id JOIN shift_outlet s ON s.id = j.shift_id AND s.outlet_id = j.outlet_id
      LEFT JOIN absensi a ON a.jadwal_id = j.id AND a.outlet_id = j.outlet_id AND a.pengguna_id = j.pengguna_id
      WHERE j.outlet_id IN (?) AND j.status = 'terbit' AND j.tanggal BETWEEN ? AND ?`, [ids, awal, akhir])),
    ...(await q(k, `SELECT i.id, i.outlet_id, i.tanggal, u.nama, NULL shift, NULL mulai, NULL selesai, NULL masuk_at, NULL pulang_at, 0 telat_menit, i.jenis status
      FROM pengajuan_izin i JOIN pengguna u ON u.id = i.pengguna_id WHERE i.outlet_id IN (?) AND i.status = 'disetujui' AND i.tanggal BETWEEN ? AND ?`, [ids, awal, akhir])),
    ...(await q(k, `SELECT a.id, a.outlet_id, a.tanggal, u.nama, NULL shift, NULL mulai, NULL selesai, a.masuk_at, a.pulang_at, COALESCE(a.telat_menit, 0) telat_menit, a.status
      FROM absensi a JOIN pengguna u ON u.id = a.pengguna_id WHERE a.outlet_id IN (?) AND a.tanggal BETWEEN ? AND ?
        AND (a.jadwal_id IS NULL OR NOT EXISTS (SELECT 1 FROM jadwal_shift j WHERE j.id = a.jadwal_id AND j.status = 'terbit'))`, [ids, awal, akhir])),
  ].map((b) => ({ id: String(b.id), outlet_id: b.outlet_id, tanggal: tgl(b.tanggal), nama: b.nama, shift: b.shift ?? null, mulai: b.mulai ?? null, selesai: b.selesai ?? null,
    masuk_at: waktu(b.masuk_at), pulang_at: waktu(b.pulang_at), telat_menit: Number(b.telat_menit), status: String(b.status) }));
  baris.sort((x, y) => String(x.tanggal).localeCompare(String(y.tanggal)) || (x.mulai == null ? (y.mulai == null ? 0 : 1) : y.mulai == null ? -1 : String(x.mulai).localeCompare(String(y.mulai))) || nama(x.nama, y.nama));
  const aktif = (await q(k, `SELECT a.id, a.outlet_id, u.nama, s.nama shift, a.masuk_at, COALESCE(a.telat_menit, 0) telat_menit
      FROM absensi a JOIN pengguna u ON u.id = a.pengguna_id LEFT JOIN jadwal_shift j ON j.id = a.jadwal_id AND j.outlet_id = a.outlet_id LEFT JOIN shift_outlet s ON s.id = j.shift_id AND s.outlet_id = a.outlet_id
      WHERE a.outlet_id IN (?) AND a.pulang_at IS NULL AND a.masuk_at <= UTC_TIMESTAMP(6) AND a.masuk_at > UTC_TIMESTAMP(6) - INTERVAL 24 HOUR`, [ids]))
    .sort((x, y) => String(x.masuk_at).localeCompare(String(y.masuk_at)) || nama(x.nama, y.nama))
    .map((x) => ({ id: String(x.id), outlet_id: x.outlet_id, nama: x.nama, shift: x.shift ?? null, masuk_at: waktu(x.masuk_at), telat_menit: Number(x.telat_menit) }));
  return { outlets: milik.map((o) => ({ id: o.id, nama: o.nama })), jadwal: baris, aktif };
}

/** karyawan_outlet_saya() — daftar staf outlet milik Mitra */
export async function karyawanOutletSaya(k: Konteks) {
  if (k.uid == null) return [];
  const r = await q(k, `SELECT u.id, u.nama, o.id outlet_id, o.nama outlet, p.foto_path, u.no_hp, p.alamat_domisili, p.alamat_ktp,
      (SELECT DATE_FORMAT(MIN(kk.tgl_masuk), '%Y-%m-%d') FROM karyawan kk WHERE kk.pengguna_id = u.id AND kk.deleted_at IS NULL) tgl_masuk,
      (SELECT JSON_ARRAYAGG(x.p) FROM (SELECT DISTINCT CAST(t2.peran AS CHAR) p FROM penugasan t2 WHERE t2.pengguna_id = u.id AND t2.outlet_id = o.id AND t2.peran IN ('kasir','barista','spv')) x) peran
    FROM (SELECT DISTINCT t.pengguna_id, t.outlet_id FROM penugasan t WHERE t.peran IN ('kasir','barista','spv') AND t.outlet_id IS NOT NULL) t
    JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif' AND NOT u.akun_tablet
    JOIN outlet o ON o.id = t.outlet_id AND o.deleted_at IS NULL LEFT JOIN profil_karyawan p ON p.pengguna_id = u.id
    WHERE EXISTS (SELECT 1 FROM penugasan m JOIN pengguna pm ON pm.id = m.pengguna_id AND pm.status = 'aktif' WHERE m.pengguna_id = ? AND m.peran = 'mitra' AND m.outlet_id = o.id)`, [k.uid]);
  const bt = (s: unknown) => { if (s == null) return null; const x = String(s).replace(/^ +| +$/g, ""); return x === "" ? null : x; };
  return r.sort((x, y) => nama(x.outlet, y.outlet) || nama(x.nama, y.nama)).map((x) => {
    const peran = (typeof x.peran === "string" ? JSON.parse(x.peran) : x.peran) as string[] | null;
    return { id: x.id, nama: x.nama, outlet_id: x.outlet_id, outlet: x.outlet, peran: peran ? [...peran].sort(urutNama) : null, foto_path: x.foto_path ?? null,
      no_wa: bt(x.no_hp), alamat: bt(x.alamat_domisili) ?? bt(x.alamat_ktp), tgl_masuk: x.tgl_masuk ?? null } as Json;
  });
}

/** retensi_absen_internal.otorisasi(false) */
async function otorisasiRetensi(k: Konteks) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Tidak diizinkan");
}
const ukuranSql = "COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.size')) AS SIGNED), 0)";

/** daftar_foto_absen_hapus(d, a) */
export async function daftarFotoAbsenHapus(k: Konteks, a: { d: string | null; a: string | null }) {
  await otorisasiRetensi(k);
  const { d, a: s } = a;
  if (d == null || s == null || d > s || (Date.parse(s) - Date.parse(d)) / 864e5 > 366 || s > hariIniWib()) throw new GalatRpc("Pilih rentang tanggal yang valid, maksimal 366 hari sampai hari ini");
  const dari = `${tambahHari(d, -1)} 17:00:00`, sampai = `${s} 17:00:00`;
  const r = (await satu(k, `SELECT COUNT(*) n, CAST(COALESCE(SUM(${ukuranSql}), 0) AS CHAR) b FROM storage__objects WHERE bucket_id = 'absensi' AND created_at >= ? AND created_at < ?`, [dari, sampai]))!;
  const files = await q(k, `SELECT s.name, s.created_at, ${ukuranSql.replace("metadata", "s.metadata")} bytes,
      (SELECT u.nama FROM absensi x JOIN pengguna u ON u.id = x.pengguna_id WHERE x.masuk_foto = s.name OR x.pulang_foto = s.name LIMIT 1) nama,
      (SELECT ot.nama FROM absensi x JOIN outlet ot ON ot.id = x.outlet_id WHERE x.masuk_foto = s.name OR x.pulang_foto = s.name LIMIT 1) outlet
    FROM storage__objects s WHERE s.bucket_id = 'absensi' AND s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at, s.name LIMIT 100`, [dari, sampai]);
  const riw = await q(k, `SELECT l.waktu, l.aksi, JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.status')) status, JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.jumlah')) jumlah,
      JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.otomatis')) otomatis, u.nama FROM log_aktivitas l LEFT JOIN pengguna u ON u.id = l.pengguna_id WHERE l.entitas = 'storage.absensi' ORDER BY l.waktu DESC LIMIT 20`);
  const jnull = (v: unknown) => (v == null || v === "null" ? null : String(v));
  return { jumlah: Number(r.n), bytes: Number(r.b),
    files: files.map((f) => ({ path: f.name, created_at: waktu(f.created_at), bytes: Number(f.bytes), nama: f.nama ?? "Unggahan belum terhubung", outlet: f.outlet ?? "—" })),
    riwayat: riw.map((x) => ({ waktu: waktu(x.waktu), aksi: x.aksi, status: jnull(x.status), jumlah: jnull(x.jumlah), otomatis: jnull(x.otomatis), nama: x.nama ?? null })) };
}

/** pengaturan_retensi_foto(p_hari, p_jadwal, p_versi, p_simpan) */
export async function pengaturanRetensiFoto(k: Konteks, a: { p_hari?: number | null; p_jadwal?: string | null; p_versi?: number | null; p_simpan?: boolean | null }) {
  await otorisasiRetensi(k);
  const cfg = (await satu(k, "SELECT * FROM retensi_absen_internal__pengaturan WHERE id FOR UPDATE"))!;
  const pratinjau = a.p_hari != null;
  const hari = a.p_hari ?? Number(cfg.hari), jadwal = a.p_jadwal ?? String(cfg.jadwal);
  if (![7, 30].includes(hari) || !["harian", "akhir_bulan"].includes(jadwal)) throw new GalatRpc("Pilihan retensi tidak valid");
  let versi = Number(cfg.versi), n = 0, ukuran = 0;
  if (a.p_simpan) {
    if ((a.p_versi ?? null) !== versi) throw new GalatRpc("Pengaturan berubah. Muat ulang dan periksa kembali");
    await k.c.query("UPDATE retensi_absen_internal__pengaturan SET hari = ?, jadwal = ?, versi = versi + 1 WHERE id", [hari, jadwal]);
    await catatLog(k, "atur_retensi_foto", "storage.absensi.retensi", "pengaturan", null, { hari_lama: Number(cfg.hari), jadwal_lama: cfg.jadwal, hari, jadwal });
    versi += 1;
  }
  if (pratinjau && !a.p_simpan) {
    const r = (await satu(k, `SELECT COUNT(*) n, CAST(COALESCE(SUM(${ukuranSql}), 0) AS CHAR) b FROM storage__objects WHERE bucket_id = 'absensi' AND created_at < UTC_TIMESTAMP(6) - INTERVAL ? DAY`, [hari]))!;
    n = Number(r.n); ukuran = Number(r.b);
  }
  return { hari, jadwal, versi, jumlah: n, bytes: ukuran };
}
