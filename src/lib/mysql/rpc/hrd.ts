// M5a: HRD — absensi, izin/libur/sakit, tukar shift, jatah libur.
import { GalatRpc, hariIniWib, keUtcMikro, q, satu, tambahHari, type Konteks } from "./dasar";
import { kelolaSdm } from "./izin";
import { catatLog, keJsonPg, kunci, peranDiOutlet, waktuPgJson } from "./umum";
import { hapus, sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const trimPg = (s: string | null | undefined) => (s == null ? null : s.replace(/^ +| +$/g, ""));
const kosong = (s: string | null | undefined) => (trimPg(s) ?? "") === "";
const kiniUtc = async (k: Konteks) => String((await satu(k, "SELECT DATE_FORMAT(UTC_TIMESTAMP(6), '%Y-%m-%d %H:%i:%s.%f') t"))!.t);
const msUtc = (s: string) => Date.parse(s.replace(" ", "T").slice(0, 23) + "Z");
const tglStr = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const ddmmyyyy = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** objek storage terunggah (opsional: dalam N menit terakhir) */
async function objek(k: Konteks, bucket: string, nama: string, menit?: number) {
  return Boolean(await satu(k, `SELECT 1 FROM storage__objects WHERE bucket_id = ? AND name = ? ${menit != null ? "AND created_at > UTC_TIMESTAMP(6) - INTERVAL ? MINUTE" : ""}`,
    menit != null ? [bucket, nama, menit] : [bucket, nama]));
}

/** absen_karyawan(p_outlet, p_jenis, p_foto, p_lat, p_lng, p_akurasi, p_catatan, p_client) */
export async function absenKaryawan(k: Konteks, a: { p_outlet: string; p_jenis: string | null; p_foto: string | null; p_lat: number | null; p_lng: number | null; p_akurasi: number | null; p_catatan: string | null; p_client: string | null }) {
  const uid = k.uid;
  if (uid == null || !(await peranDiOutlet(k, a.p_outlet, ["kasir", "barista", "spv"]))) throw new GalatRpc("Anda tidak bertugas di outlet ini");
  if (a.p_client == null || a.p_jenis == null || !["masuk", "pulang"].includes(a.p_jenis)) throw new GalatRpc("Permintaan absensi tidak valid");
  await kunci(k, `absen:${uid}`);
  await kunci(k, `sdm:${a.p_outlet}`);
  const lama = await satu(k, "SELECT hasil FROM matur_internal__absen_request WHERE client_id = ? AND pengguna_id = ? AND jenis = ?", [a.p_client, uid, a.p_jenis]);
  if (lama) return typeof lama.hasil === "string" ? JSON.parse(lama.hasil) : lama.hasil;
  const { p_lat: lat, p_lng: lng, p_akurasi: ak } = a;
  if (lat == null || lng == null || ak == null || lat < -90 || lat > 90 || lng < -180 || lng > 180 || ak < 0 || ak > 200)
    throw new GalatRpc("Lokasi wajib dan akurasi maksimal 200 m. Aktifkan GPS lalu coba lagi");
  const foto = a.p_foto;
  if (foto == null || foto.split("/")[0] !== uid || !(await objek(k, "absensi", foto, 10))
    || (await satu(k, "SELECT 1 FROM absensi WHERE masuk_foto = ? OR pulang_foto = ?", [foto, foto]))) throw new GalatRpc("Ambil foto baru melalui kamera");
  const cfg = await satu(k, "SELECT * FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [a.p_outlet]);
  if (!cfg) throw new GalatRpc("Outlet tidak tersedia");
  let lokvalid = false;
  if (cfg.absen_lat != null && cfg.absen_lng != null) {
    const rad = (x: number) => (x * Math.PI) / 180, la = Number(cfg.absen_lat), lo = Number(cfg.absen_lng);
    const dist = 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.sin(rad(lat - la) / 2) ** 2 + Math.cos(rad(la)) * Math.cos(rad(lat)) * Math.sin(rad(lng - lo) / 2) ** 2)));
    if (dist > Number(cfg.absen_radius_meter) + Math.min(ak, 50)) throw new GalatRpc("Lokasi di luar radius outlet. Hubungi HRD untuk pengecualian/koreksi");
    lokvalid = true;
  }
  const kini = await kiniUtc(k);
  const ab = await satu(k, "SELECT * FROM absensi WHERE pengguna_id = ? AND pulang_at IS NULL AND masuk_at > ? - INTERVAL 20 HOUR ORDER BY masuk_at DESC LIMIT 1 FOR UPDATE", [uid, kini]);
  const catatan = trimPg(a.p_catatan)?.slice(0, 1000) || null;
  let hasil: Json;
  if (a.p_jenis === "masuk") {
    if (ab) throw new GalatRpc("Anda sudah Clock In, lakukan Clock Out dahulu");
    const hari = hariIniWib();
    const mulai = "(TIMESTAMP(js.tanggal, sh.jam_mulai) - INTERVAL 7 HOUR)";
    const j = await satu(k, `SELECT js.id, js.tanggal, sh.nama, DATE_FORMAT(${mulai}, '%Y-%m-%d %H:%i:%s.%f') awal FROM jadwal_shift js JOIN shift_outlet sh ON sh.id = js.shift_id
      WHERE js.pengguna_id = ? AND js.outlet_id = ? AND js.status = 'terbit' AND js.tanggal BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM absensi ab WHERE ab.jadwal_id = js.id)
        AND ? >= ${mulai} - INTERVAL 2 HOUR
        AND ? <= TIMESTAMP(js.tanggal, sh.jam_selesai) + INTERVAL IF(sh.jam_selesai <= sh.jam_mulai, 1, 0) DAY - INTERVAL 7 HOUR
      ORDER BY ABS(TIMESTAMPDIFF(MICROSECOND, ${mulai}, ?)) LIMIT 1`, [uid, a.p_outlet, tambahHari(hari, -1), hari, kini, kini, kini]);
    let st = "tanpa_jadwal", tel = 0;
    if (j) {
      const tol = (await satu(k, "SELECT COALESCE(toleransi_telat_menit, 5) t FROM perusahaan LIMIT 1"))?.t;
      tel = Math.max(Math.ceil((msUtc(kini) - msUtc(String(j.awal))) / 60000), 0);
      if (tel > Number(tol ?? 5)) st = "telat"; else { st = "tepat"; tel = 0; }
    }
    const baru = await sisip(k, "absensi", { outlet_id: a.p_outlet, pengguna_id: uid, jadwal_id: j?.id ?? null, tanggal: j ? tglStr(j.tanggal) : hari, masuk_at: kini, masuk_foto: foto,
      masuk_lat: lat, masuk_lng: lng, masuk_akurasi: ak, status: st, telat_menit: tel, perangkat: "hp", masuk_catatan: catatan, masuk_lokasi_valid: lokvalid ? 1 : 0 });
    hasil = { id: baru.id, status: st, telat_menit: tel, shift: j?.nama ?? null, waktu: waktuPgJson(kini), lokasi_valid: lokvalid };
  } else {
    if (!ab || ab.outlet_id !== a.p_outlet) throw new GalatRpc("Belum ada Clock In terbuka pada outlet ini");
    await ubah(k, "absensi", "id = ?", [ab.id], { pulang_at: kini, pulang_foto: foto, pulang_lat: lat, pulang_lng: lng, pulang_akurasi: ak, pulang_catatan: catatan, pulang_lokasi_valid: lokvalid ? 1 : 0 });
    hasil = { id: ab.id, menit: Math.floor((msUtc(kini) - msUtc(String(ab.masuk_at))) / 60000), waktu: waktuPgJson(kini), lokasi_valid: lokvalid };
  }
  await k.c.query("INSERT INTO matur_internal__absen_request (client_id, pengguna_id, jenis, hasil) VALUES (?, ?, ?, ?)", [a.p_client, uid, a.p_jenis, JSON.stringify(hasil)]);
  return hasil;
}

/** cek_jatah_libur(p_pengguna, p_tanggal) */
async function cekJatahLibur(k: Konteks, u: string, t: string) {
  const dow = (new Date(t + "T00:00:00Z").getUTCDay() + 6) % 7;
  const awal = tambahHari(t, -dow), akhir = tambahHari(awal, 6);
  const r = await satu(k, "SELECT COALESCE(u.jatah_libur, (SELECT jatah_libur_default FROM perusahaan LIMIT 1), 1) j FROM pengguna u WHERE u.id = ?", [u]);
  const jatah = r ? Number(r.j) : null;
  const n = Number((await satu(k, "SELECT COUNT(*) n FROM pengajuan_izin WHERE pengguna_id = ? AND jenis = 'libur' AND status IN ('menunggu','disetujui') AND tanggal BETWEEN ? AND ?", [u, awal, akhir]))!.n);
  if (jatah != null && n >= jatah) throw new GalatRpc(`Jatah libur minggu ${ddmm(awal)} – ${ddmm(akhir)} sudah penuh (${jatah} hari/minggu)`);
}

/** ajukan_izin(p_outlet, p_jenis, p_tanggal, p_alasan, p_pengguna) */
export async function ajukanIzin(k: Konteks, a: { p_outlet: string | null; p_jenis: string | null; p_tanggal: string | null; p_alasan: string | null; p_pengguna?: string | null }) {
  const uid = k.uid, siapa = a.p_pengguna ?? uid, hari = hariIniWib();
  const atasan = a.p_pengguna != null && (uid == null || a.p_pengguna !== uid) && uid != null;
  if (a.p_jenis == null || !["izin", "libur", "sakit"].includes(a.p_jenis)) { if (a.p_jenis != null) throw new GalatRpc("Jenis tidak valid"); }
  const cfg = await satu(k, "SELECT izin_min_hari, libur_mingguan_dibuka FROM perusahaan LIMIT 1");
  const t = a.p_tanggal;
  if (atasan) {
    if (!(await kelolaSdm(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
    if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ?", [siapa, a.p_outlet]))) throw new GalatRpc("Staf tidak bertugas di outlet ini");
  } else {
    if (a.p_outlet == null || !(await peranDiOutlet(k, a.p_outlet, ["kasir", "barista", "spv"]))) throw new GalatRpc("Anda tidak bertugas di outlet ini");
    const min = cfg?.izin_min_hari == null ? 3 : Number(cfg.izin_min_hari);
    if (a.p_jenis === "izin" && t != null && t < tambahHari(hari, min)) throw new GalatRpc(`Izin wajib diajukan minimal H-${min} (paling cepat ${ddmmyyyy(tambahHari(hari, min))})`);
    if (a.p_jenis === "libur" && !(Number(cfg?.libur_mingguan_dibuka ?? 0) === 1)) throw new GalatRpc("Pengajuan libur mingguan sedang ditutup HRD");
    if (a.p_jenis === "libur" && t != null && t <= hari) throw new GalatRpc("Libur hanya untuk tanggal ke depan");
    if (a.p_jenis === "libur" && siapa != null && t != null) await cekJatahLibur(k, siapa, t);
    if (a.p_jenis === "sakit" && t != null && t < hari) throw new GalatRpc("Tanggal sudah lewat");
    if (a.p_jenis !== "libur" && kosong(a.p_alasan)) throw new GalatRpc("Alasan wajib diisi");
  }
  if (await satu(k, "SELECT 1 FROM pengajuan_izin WHERE pengguna_id = ? AND tanggal = ? AND status IN ('menunggu','disetujui')", [siapa, t])) throw new GalatRpc("Sudah ada pengajuan di tanggal itu");
  if (a.p_jenis == null) throw new GalatRpc('null value in column "jenis" of relation "pengajuan_izin" violates not-null constraint');
  const kini = atasan ? await kiniUtc(k) : null;
  const b = await sisip(k, "pengajuan_izin", { outlet_id: a.p_outlet, pengguna_id: siapa, jenis: a.p_jenis, tanggal: t, alasan: trimPg(a.p_alasan) || null,
    status: atasan ? "disetujui" : "menunggu", diputus_oleh: atasan ? uid : null, diputus_at: kini });
  if (atasan) await hapus(k, "jadwal_shift", "pengguna_id = ? AND tanggal = ? AND outlet_id = ?", [siapa, t, a.p_outlet]);
  return b.id;
}

/** ajukan_tukar(p_jadwal_saya, p_jadwal_rekan, p_alasan) */
export async function ajukanTukar(k: Konteks, a: { p_jadwal_saya: string | null; p_jadwal_rekan: string | null; p_alasan: string | null }) {
  const besok = tambahHari(hariIniWib(), 1);
  const x = await satu(k, "SELECT * FROM jadwal_shift WHERE id = ?", [a.p_jadwal_saya]);
  const y = await satu(k, "SELECT * FROM jadwal_shift WHERE id = ?", [a.p_jadwal_rekan]);
  if (!x || !y || x.pengguna_id !== k.uid) throw new GalatRpc("Jadwal tidak ditemukan");
  if (x.status !== "terbit" || y.status !== "terbit") throw new GalatRpc("Hanya jadwal yang sudah terbit");
  if (x.outlet_id !== y.outlet_id) throw new GalatRpc("Harus di outlet yang sama");
  if (y.pengguna_id === k.uid) throw new GalatRpc("Pilih jadwal rekan lain");
  if (tglStr(x.tanggal) < besok || tglStr(y.tanggal) < besok) throw new GalatRpc("Tukar shift paling lambat H-1");
  if (await satu(k, "SELECT 1 FROM tukar_shift WHERE status IN ('menunggu_rekan','menunggu_atasan') AND (jadwal_pengaju IN (?, ?) OR jadwal_rekan IN (?, ?))", [x.id, y.id, x.id, y.id]))
    throw new GalatRpc("Salah satu jadwal sedang dalam pengajuan tukar");
  const b = await sisip(k, "tukar_shift", { outlet_id: x.outlet_id, pengaju_id: x.pengguna_id, jadwal_pengaju: x.id, rekan_id: y.pengguna_id, jadwal_rekan: y.id, alasan: trimPg(a.p_alasan) || null });
  return b.id;
}

/** atur_jatah_libur(p_uid, p_outlet, p_jatah) */
export async function aturJatahLibur(k: Konteks, a: { p_uid: string | null; p_outlet: string | null; p_jatah: number | null }) {
  if (!(await kelolaSdm(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ?", [a.p_uid, a.p_outlet]))) throw new GalatRpc("Staf tidak bertugas di outlet ini");
  if (a.p_jatah != null && (a.p_jatah < 0 || a.p_jatah > 6)) throw new GalatRpc("Jatah libur 0-6 hari");
  await ubah(k, "pengguna", "id = ?", [a.p_uid], { jatah_libur: a.p_jatah });
  return null;
}

/** batal_izin(p_id) */
export async function batalIzin(k: Konteks, a: { p_id: string | null }) {
  const r = await ubah(k, "pengajuan_izin", "id = ? AND pengguna_id = ? AND status = 'menunggu'", [a.p_id, k.uid], { status: "dibatalkan" });
  if (!r.length) throw new GalatRpc("Pengajuan tidak bisa dibatalkan");
  return null;
}

/** batal_izin_atasan(p_id) */
export async function batalIzinAtasan(k: Konteks, a: { p_id: string | null }) {
  const r = await satu(k, "SELECT * FROM pengajuan_izin WHERE id = ?", [a.p_id]);
  if (!r || !(await kelolaSdm(k, r.outlet_id as string))) throw new GalatRpc("Tidak diizinkan");
  if (!["menunggu", "disetujui"].includes(String(r.status))) throw new GalatRpc("Pengajuan sudah tidak aktif");
  await ubah(k, "pengajuan_izin", "id = ?", [a.p_id], { status: "dibatalkan", diputus_oleh: k.uid, diputus_at: await kiniUtc(k) });
  return null;
}

/** batal_tukar(p_id) */
export async function batalTukar(k: Konteks, a: { p_id: string | null }) {
  const r = await ubah(k, "tukar_shift", "id = ? AND pengaju_id = ? AND status IN ('menunggu_rekan','menunggu_atasan')", [a.p_id, k.uid], { status: "dibatalkan" });
  if (!r.length) throw new GalatRpc("Pengajuan tidak bisa dibatalkan");
  return null;
}

/** jawab_tukar(p_id, p_terima) */
export async function jawabTukar(k: Konteks, a: { p_id: string | null; p_terima: boolean | null }) {
  const r = await ubah(k, "tukar_shift", "id = ? AND rekan_id = ? AND status = 'menunggu_rekan'", [a.p_id, k.uid],
    { status: a.p_terima ? "menunggu_atasan" : "ditolak", alasan_tolak: a.p_terima ? null : "Ditolak rekan" });
  if (!r.length) throw new GalatRpc("Pengajuan tidak ditemukan");
  return null;
}

/** putus_izin(p_id, p_setuju, p_alasan) → jumlah jadwal dihapus */
export async function putusIzin(k: Konteks, a: { p_id: string | null; p_setuju: boolean | null; p_alasan: string | null }) {
  const r = await satu(k, "SELECT * FROM pengajuan_izin WHERE id = ?", [a.p_id]);
  if (!r || !(await kelolaSdm(k, r.outlet_id as string))) throw new GalatRpc("Tidak diizinkan");
  if (r.status !== "menunggu") throw new GalatRpc("Pengajuan sudah diputus");
  if (!a.p_setuju && kosong(a.p_alasan)) throw new GalatRpc("Alasan penolakan wajib diisi");
  await ubah(k, "pengajuan_izin", "id = ?", [a.p_id], { status: a.p_setuju ? "disetujui" : "ditolak", alasan_tolak: a.p_setuju ? null : trimPg(a.p_alasan), diputus_oleh: k.uid, diputus_at: await kiniUtc(k) });
  if (a.p_setuju) return (await hapus(k, "jadwal_shift", "pengguna_id = ? AND tanggal = ? AND outlet_id = ?", [r.pengguna_id, tglStr(r.tanggal), r.outlet_id])).length;
  return 0;
}

/** putus_tukar(p_id, p_setuju, p_alasan) */
export async function putusTukar(k: Konteks, a: { p_id: string | null; p_setuju: boolean | null; p_alasan: string | null }) {
  const r = await satu(k, "SELECT * FROM tukar_shift WHERE id = ?", [a.p_id]);
  if (!r || !(await kelolaSdm(k, r.outlet_id as string))) throw new GalatRpc("Tidak diizinkan");
  if (r.status !== "menunggu_atasan") throw new GalatRpc("Pengajuan belum diterima rekan atau sudah diputus");
  if (a.p_setuju) {
    if (!(await satu(k, "SELECT 1 FROM jadwal_shift WHERE id = ? AND pengguna_id = ?", [r.jadwal_pengaju, r.pengaju_id]))
      || !(await satu(k, "SELECT 1 FROM jadwal_shift WHERE id = ? AND pengguna_id = ?", [r.jadwal_rekan, r.rekan_id]))) throw new GalatRpc("Jadwal sudah berubah sejak diajukan");
    await ubah(k, "jadwal_shift", "id = ?", [r.jadwal_pengaju], { pengguna_id: r.rekan_id });
    await ubah(k, "jadwal_shift", "id = ?", [r.jadwal_rekan], { pengguna_id: r.pengaju_id });
  } else if (kosong(a.p_alasan)) throw new GalatRpc("Alasan penolakan wajib diisi");
  await ubah(k, "tukar_shift", "id = ?", [a.p_id], { status: a.p_setuju ? "disetujui" : "ditolak", alasan_tolak: a.p_setuju ? null : trimPg(a.p_alasan), diputus_oleh: k.uid, diputus_at: await kiniUtc(k) });
  return null;
}

/** edit_absensi(p_id, p_masuk, p_pulang, p_catatan, p_alasan, p_hapus) */
export async function editAbsensi(k: Konteks, a: { p_id: string | null; p_masuk: string | null; p_pulang: string | null; p_catatan: string | null; p_alasan: string | null; p_hapus?: boolean | null }) {
  const hapusIni = a.p_hapus === undefined ? false : a.p_hapus;
  const ab = await satu(k, "SELECT * FROM absensi WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!ab || !(await kelolaSdm(k, ab.outlet_id as string))) throw new GalatRpc("Absensi tidak ditemukan atau tidak diizinkan");
  const alasan = trimPg(a.p_alasan ?? "")!;
  if ([...alasan].length < 3 || [...alasan].length > 300) throw new GalatRpc("Alasan wajib 3–300 karakter");
  const tanggal = tglStr(ab.tanggal), periode = tanggal.slice(0, 8) + "01";
  await q(k, "SELECT id FROM penggajian WHERE mode = 'asli' AND outlet_id = ? AND periode = ? FOR UPDATE", [ab.outlet_id, periode]);
  if (await satu(k, "SELECT 1 FROM penggajian WHERE mode = 'asli' AND outlet_id = ? AND periode = ? AND status = 'final'", [ab.outlet_id, periode]))
    throw new GalatRpc("Gaji bulan ini sudah final. Buka kembali penggajian sebelum mengubah absensi");
  const masuk = keUtcMikro(a.p_masuk), pulang = keUtcMikro(a.p_pulang);
  await catatLog(k, hapusIni ? "hapus_absensi" : "edit_absensi", "absensi", String(a.p_id), keJsonPg("absensi", ab),
    { alasan, masuk_at: masuk == null ? null : waktuPgJson(masuk), pulang_at: pulang == null ? null : waktuPgJson(pulang), catatan: a.p_catatan ?? null });
  if (hapusIni) { await hapus(k, "absensi", "id = ?", [a.p_id]); return null; }
  const kini = await kiniUtc(k);
  if (masuk == null || masuk > kini || (pulang != null && (pulang < masuk || pulang > kini))) throw new GalatRpc("Jam masuk/pulang tidak valid");
  const tglMasuk = new Date(msUtc(masuk) + 7 * 36e5).toISOString().slice(0, 10);
  if (tglMasuk < tanggal || tglMasuk > tambahHari(tanggal, 1)) throw new GalatRpc("Jam masuk harus sesuai tanggal kerja");
  const j = ab.jadwal_id == null ? null : await satu(k, "SELECT TIME_FORMAT(s.jam_mulai, '%H:%i:%s') jam FROM jadwal_shift js JOIN shift_outlet s ON s.id = js.shift_id WHERE js.id = ?", [ab.jadwal_id]);
  let st = "tanpa_jadwal", tel = 0;
  if (j) {
    const tol = Number((await satu(k, "SELECT COALESCE(toleransi_telat_menit, 5) t FROM perusahaan LIMIT 1"))?.t ?? 5);
    const menit = (msUtc(masuk) + 7 * 36e5 - Date.parse(`${tanggal}T${String(j.jam).padStart(8, "0")}Z`)) / 60000;
    st = "tepat";
    if (menit > tol) { st = "telat"; tel = Math.ceil(menit); }
  }
  await ubah(k, "absensi", "id = ?", [a.p_id], { masuk_at: masuk, pulang_at: pulang, catatan: trimPg(a.p_catatan)?.slice(0, 300) || null, status: st, telat_menit: tel });
  return null;
}
