// Port RPC alur POS tim/perangkat yang terlewat dari inventaris (dipanggil lewat pos-tim-actions & panel admin POS).
import bcrypt from "bcryptjs";
import { GalatRpc, q, satu, sekarangMysql, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, peranDiOutlet, sha256 } from "./umum";
import { kasRingkas } from "./kas";
import { adminPosOutlet, cekPinTim, perangkatTim } from "./pos-akses";
import { hapus, sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const trim = (v: unknown) => (v == null ? "" : String(v)).replace(/^\s+|\s+$/g, "");
const potong = (v: unknown, n: number) => (v == null ? null : [...String(v)].slice(0, n).join(""));
const utc = (v: unknown) => new Date(String(v).replace(" ", "T") + "Z");

/** Pola umum: HRD/Admin Gudang hanya untuk outlet yang dikelolanya. */
async function jagaAdminOutlet(k: Konteks, outlet: string | null | undefined) {
  if (k.uid && (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('hrd', 'admin_gudang') LIMIT 1", [k.uid])) && !(await adminPosOutlet(k, outlet ?? null as never)))
    throw new GalatRpc("Outlet di luar kewenangan");
}

/** akses_pos_staf(p_uid, p_outlet, p_boleh) */
export async function aksesPosStaf(k: Konteks, a: { p_uid: string; p_outlet: string; p_boleh: boolean }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya admin staf");
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran IN ('kasir', 'barista', 'spv')", [a.p_uid, a.p_outlet]))) throw new GalatRpc("Staf tidak terdaftar di outlet");
  const ada = async (peran: string[]) => Boolean(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran IN (?)", [a.p_uid, a.p_outlet, peran]));
  if (a.p_boleh) { if (!(await ada(["kasir"]))) await sisip(k, "penugasan", { pengguna_id: a.p_uid, outlet_id: a.p_outlet, peran: "kasir" }); }
  else {
    if (!(await ada(["barista", "spv"]))) await sisip(k, "penugasan", { pengguna_id: a.p_uid, outlet_id: a.p_outlet, peran: "barista" });
    await hapus(k, "penugasan", "pengguna_id = ? AND outlet_id = ? AND peran = 'kasir'", [a.p_uid, a.p_outlet]);
  }
  await catatLog(k, "akses_pos_staf", "pengguna", a.p_uid, null, { outlet: a.p_outlet, boleh: a.p_boleh });
  return null;
}

/** atur_tablet_pos(p_id, p_aktif, p_alasan) */
export async function aturTabletPos(k: Konteks, a: { p_id: string; p_aktif: boolean; p_alasan: string | null }) {
  const o = (await satu(k, "SELECT outlet_id FROM pos_perangkat WHERE id = ?", [a.p_id]))?.outlet_id as string | undefined;
  await jagaAdminOutlet(k, o ?? null);
  const d = await satu(k, "SELECT * FROM pos_perangkat WHERE id = ?", [a.p_id]);
  if (!d) throw new GalatRpc("Perangkat tidak ditemukan");
  if (!k.uid || !((await punyaPeran(k, ["owner", "hrd", "admin_gudang", "admin_pusat"])) || (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran = 'spv'", [k.uid, d.outlet_id]))))
    throw new GalatRpc("Hanya admin perangkat");
  if (trim(a.p_alasan).length < 3) throw new GalatRpc("Alasan wajib");
  const kini = sekarangMysql(new Date());
  await ubah(k, "pos_perangkat", "id = ?", [a.p_id], { status: a.p_aktif ? "aktif" : "dicabut", disetujui_oleh: k.uid, diubah_at: kini });
  if (d.akun_id != null) await ubah(k, "pengguna", "id = ? AND akun_tablet", [d.akun_id], { status: a.p_aktif ? "aktif" : "nonaktif" });
  await catatLog(k, "akses_tablet", "pos_perangkat", a.p_id, null, { aktif: a.p_aktif, alasan: a.p_alasan });
  return null;
}

/** email_login_staf(p_uid, p_email, p_password) — migrasi akun kode staf lama ke email pribadi. */
export async function emailLoginStaf(k: Konteks, a: { p_uid: string; p_email: string | null; p_password: string | null }) {
  const baru = a.p_email == null ? null : trim(a.p_email).toLowerCase();
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya admin staf");
  if (!(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND email LIKE '%@pin.matur.id'", [a.p_uid])) || !(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('kasir', 'barista', 'spv')", [a.p_uid])))
    throw new GalatRpc("Hanya migrasi akun kode staf lama");
  if (baru == null || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(baru) || baru.endsWith("@pin.matur.id") || [...(a.p_password ?? "")].length < 8) throw new GalatRpc("Email pribadi dan password minimal 8 karakter wajib");
  if (await satu(k, "SELECT 1 FROM akun WHERE LOWER(email) = ? AND id <> ?", [baru, a.p_uid])) throw new GalatRpc("Email sudah digunakan. Hubungi Owner untuk pemeriksaan akun ganda");
  const kini = sekarangMysql(new Date());
  await k.c.query("UPDATE akun SET email = ?, encrypted_password = ?, email_confirmed_at = ?, updated_at = ? WHERE id = ?", [baru, await bcrypt.hash(a.p_password!, 10), kini, kini, a.p_uid]);
  await ubah(k, "pengguna", "id = ?", [a.p_uid], { email: baru });
  await catatLog(k, "email_login_staf", "pengguna", a.p_uid, null, { email: baru });
  return null;
}

/** atur_operasional_outlet(p_outlet, p_awal, p_offline, p_lat, p_lng, p_radius) */
export async function aturOperasionalOutlet(k: Konteks, a: { p_outlet: string; p_awal: number | null; p_offline: number | null; p_lat: number | null; p_lng: number | null; p_radius: number | null }) {
  if (!(await adminPosOutlet(k, a.p_outlet))) throw new GalatRpc("Outlet di luar kewenangan");
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya admin operasional");
  const di = (v: number | null, x: number, y: number) => v != null && v >= x && v <= y;
  if (!di(a.p_awal, 0, 120) || !di(a.p_offline, 1, 120) || !di(a.p_radius, 20, 5000) || (a.p_lat == null) !== (a.p_lng == null) || (a.p_lat != null && (!di(a.p_lat, -90, 90) || !di(a.p_lng, -180, 180))))
    throw new GalatRpc("Pengaturan tidak valid");
  const r = await ubah(k, "outlet", "id = ? AND mode = 'asli' AND deleted_at IS NULL", [a.p_outlet], { pos_awal_menit: a.p_awal, pos_offline_menit: a.p_offline, absen_lat: a.p_lat, absen_lng: a.p_lng, absen_radius_meter: a.p_radius });
  if (!r.length) throw new GalatRpc("Outlet tidak ditemukan");
  await catatLog(k, "atur_pos_gps", "outlet", a.p_outlet, null, { awal: a.p_awal, offline: a.p_offline, lat: a.p_lat, lng: a.p_lng, radius: a.p_radius });
  return null;
}

/** reset_akses_pos(p_outlet, p_alasan) */
export async function resetAksesPos(k: Konteks, a: { p_outlet: string | null; p_alasan: string | null }) {
  if (k.uid && (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('hrd', 'admin_gudang') LIMIT 1", [k.uid]))) {
    let tolak = false;
    if (a.p_outlet != null) tolak = !(await adminPosOutlet(k, a.p_outlet));
    else for (const o of await q(k, "SELECT id FROM outlet WHERE deleted_at IS NULL")) if (!(await adminPosOutlet(k, o.id as string))) { tolak = true; break; }
    if (tolak) throw new GalatRpc("Pilih outlet dalam kewenangan Anda");
  }
  if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya admin perangkat");
  if (trim(a.p_alasan).length < 5) throw new GalatRpc("Alasan reset minimal 5 karakter");
  const kini = sekarangMysql(new Date());
  const fo = a.p_outlet == null ? "" : " AND k.outlet_id = ?", po = a.p_outlet == null ? [] : [a.p_outlet];
  if (await satu(k, `SELECT 1 FROM matur_internal__pos_izin i JOIN sesi_kas k ON k.id = i.sesi_id WHERE k.ditutup_at IS NULL${fo} AND i.sampai_at > ? LIMIT 1`, [...po, kini]))
    throw new GalatRpc("Masih ada izin offline yang berlaku. Kunci perangkat asal atau tunggu batas izinnya sebelum reset");
  let n = 0;
  for (const s of await q(k, `SELECT * FROM sesi_kas k WHERE k.mode = 'asli' AND k.pos_tim AND k.ditutup_at IS NULL${fo} ORDER BY k.id FOR UPDATE`, po)) {
    await k.c.query("UPDATE matur_internal__pos_pindah SET batal_at = ? WHERE sesi_id = ? AND selesai_at IS NULL AND batal_at IS NULL", [kini, s.id]);
    await k.c.query("UPDATE matur_internal__pos_izin SET ditarik_at = COALESCE(ditarik_at, ?) WHERE sesi_id = ?", [kini, s.id]);
    if (s.perangkat_id != null) {
      await sisip(k, "matur_internal__pos_reset", { sesi_id: s.id, asal_id: s.perangkat_id, admin_id: k.uid, alasan: potong(a.p_alasan, 1000) });
      await ubah(k, "sesi_kas", "id = ?", [s.id], { perangkat_id: null });
    }
    n++;
  }
  const fp = a.p_outlet == null ? "1" : "outlet_id = ?";
  const d = (await ubah(k, "pos_perangkat", fp, po, { status: "aktif", diubah_at: kini, disetujui_oleh: k.uid })).length;
  await ubah(k, "pengguna", `akun_tablet AND id IN (SELECT akun_id FROM pos_perangkat WHERE ${fp})`, po, { status: "aktif" });
  const [g] = await k.c.query(`DELETE FROM matur_internal__pos_pin_gagal WHERE ${a.p_outlet == null ? "1" : "pengguna_id IN (SELECT pengguna_id FROM penugasan WHERE outlet_id = ?)"}`, po) as unknown as [{ affectedRows: number }];
  await catatLog(k, "reset_akses_pos", "pos_perangkat", null, null, { outlet: a.p_outlet, alasan: a.p_alasan, sesi_tim: n, perangkat: d, counter_pin: g.affectedRows, transaksi_dihapus: false });
  return { sesi_tim: n, perangkat: d, counter_pin: g.affectedRows };
}

/** gabung_pos_tim(p_sesi) */
export async function gabungPosTim(k: Konteks, a: { p_sesi: string }) {
  if (!k.uid) throw new GalatRpc("Masuk dahulu");
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? AND pos_tim AND ditutup_at IS NULL FOR UPDATE", [a.p_sesi]);
  if (!s || !(await peranDiOutlet(k, s.outlet_id as string, ["kasir", "barista", "spv"]))) throw new GalatRpc("Sesi tidak tersedia");
  const ab = await satu(k, `SELECT a.id FROM absensi a JOIN jadwal_shift j ON j.id = a.jadwal_id WHERE a.pengguna_id = ? AND a.outlet_id = ? AND a.pulang_at IS NULL
    AND j.shift_id = ? AND j.tanggal = ? AND j.status = 'terbit' LIMIT 1`, [k.uid, s.outlet_id, s.shift_id, s.tanggal_shift]);
  if (!ab) throw new GalatRpc("Absen masuk pada shift yang sama dahulu");
  const nm = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
  if (!(await satu(k, "SELECT 1 FROM pos_tim_anggota WHERE sesi_id = ? AND pengguna_id = ?", [s.id, k.uid])))
    await sisip(k, "pos_tim_anggota", { sesi_id: s.id, pengguna_id: k.uid, absensi_id: ab.id, nama: nm });
  await catatLog(k, "gabung_tim", "sesi_kas", s.id as string, null, null);
  return null;
}

/** kunci_pos_tim(p_outlet, p_device, p_token) */
export async function kunciPosTim(k: Konteks, a: { p_outlet: string; p_device: string | null; p_token: string | null }) {
  const dev = await perangkatTim(k, a.p_outlet, a.p_device);
  if (!dev) throw new GalatRpc("Tablet tidak sah");
  if (a.p_token != null) await k.c.query("UPDATE matur_internal__pos_izin SET ditarik_at = ? WHERE perangkat_id = ? AND token_hash = ? AND ditarik_at IS NULL", [sekarangMysql(new Date()), dev, sha256(a.p_token)]);
  return null;
}

/** tutup_pos_tim(p_sesi, p_device, p_kode, p_pin, p_aktual, p_catatan, p_pending) */
export async function tutupPosTim(k: Konteks, a: { p_sesi: string; p_device: string | null; p_kode: string | null; p_pin: string | null; p_aktual: number | null; p_catatan: string | null; p_pending: string[] | null }) {
  if (await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND kas_harian", [a.p_sesi])) throw new GalatRpc("Gunakan tutup kas harian dari akun POS outlet");
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [a.p_sesi]);
  if (!s || s.ditutup_at != null || !Number(s.pos_tim)) throw new GalatRpc("Sesi tidak tersedia");
  const dev = await perangkatTim(k, s.outlet_id as string, a.p_device);
  if (dev !== (s.perangkat_id ?? null)) throw new GalatRpc("Gunakan tablet sesi ini");
  const uid = a.p_kode == null ? null : ((await satu(k, "SELECT pengguna_id FROM matur_internal__pos_pin WHERE kode = ?", [trim(a.p_kode).toLowerCase()]))?.pengguna_id as string | undefined) ?? null;
  if (!(await cekPinTim(k, uid, a.p_pin, dev!))) return { error: "Kode/PIN salah atau dibatasi 15 menit" };
  if (!(await satu(k, "SELECT 1 FROM pos_tim_anggota WHERE sesi_id = ? AND pengguna_id = ?", [s.id, uid])) && !(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran = 'spv'", [uid, s.outlet_id])))
    throw new GalatRpc("Hanya anggota tim/SPV yang boleh menutup");
  if (a.p_aktual == null || a.p_aktual < 0) throw new GalatRpc("Isi uang fisik termasuk modal yang tersisa");
  if (await satu(k, "SELECT 1 FROM pesanan_draft WHERE outlet_id = ? AND status = 'draft' LIMIT 1", [s.outlet_id])) throw new GalatRpc("Selesaikan atau batalkan pesanan draft dahulu");
  const h = (await kasRingkas(k, s.id as string))!;
  const pend = a.p_pending ?? [];
  let n = pend.length;
  if (n > 1000 || n !== new Set(pend.filter((x) => x != null)).size) throw new GalatRpc("Daftar transaksi tertunda tidak valid");
  const harus = h.seharusnya == null ? null : Number(h.seharusnya);
  if ((a.p_aktual !== harus || n > 0) && trim(a.p_catatan).length < 3) throw new GalatRpc("Catatan wajib untuk selisih atau sinkronisasi tertunda");
  for (const x of pend) if (!(await satu(k, "SELECT 1 FROM transaksi WHERE client_id = ?", [x]))) await sisip(k, "matur_internal__pos_pending", { client_id: x, sesi_id: s.id });
  n = Number((await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pending WHERE sesi_id = ?", [s.id]))!.n);
  const pindah = Number((await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pindah WHERE sesi_id = ? AND selesai_at IS NOT NULL AND bersih_at IS NULL", [s.id]))!.n);
  const modal = s.modal_laci == null ? null : Number(s.modal_laci);
  const sel = harus == null ? null : a.p_aktual - harus;
  await ubah(k, "sesi_kas", "id = ?", [s.id], {
    ditutup_at: sekarangMysql(new Date()), ditutup_oleh: uid, fisik_akhir: a.p_aktual, kas_seharusnya: harus, setoran: modal == null ? null : a.p_aktual - modal,
    seharusnya: harus == null || modal == null ? null : harus - modal, selisih: sel, catatan_tutup: potong(a.p_catatan, 1000), pending_offline: n, rekap_status: n > 0 || pindah > 0 ? "sementara" : "final",
  });
  await catatLog({ ...k, uid }, "tutup_pos_tim", "sesi_kas", s.id as string, null, { ...h, aktual: a.p_aktual, catatan: a.p_catatan, pending: n });
  return { ...h, aktual: a.p_aktual, selisih: sel, pending: n };
}

/** perpanjang_pos_tim(p_sesi, p_menit, p_alasan) */
export async function perpanjangPosTim(k: Konteks, a: { p_sesi: string; p_menit: number | null; p_alasan: string | null }) {
  await jagaAdminOutlet(k, ((await satu(k, "SELECT outlet_id FROM sesi_kas WHERE id = ?", [a.p_sesi]))?.outlet_id as string) ?? null);
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? AND pos_tim AND ditutup_at IS NULL FOR UPDATE", [a.p_sesi]);
  if (!k.uid || !s || !((await punyaPeran(k, ["owner"])) || (await peranDiOutlet(k, s.outlet_id as string, ["spv"])))) throw new GalatRpc("Hanya SPV outlet atau Owner");
  if (a.p_menit == null || a.p_menit < 1 || a.p_menit > 180 || trim(a.p_alasan).length < 3) throw new GalatRpc("Perpanjangan 1–180 menit dan alasan wajib");
  const kini = Date.now();
  const dasar = s.batas_at == null ? kini : Math.max(utc(s.batas_at).getTime(), kini);
  const baru = dasar + a.p_menit * 60000;
  if (baru > utc(s.dibuka_at).getTime() + 20 * 3600000) throw new GalatRpc("Sesi maksimal 20 jam; serah terima ke tim berikutnya");
  await ubah(k, "sesi_kas", "id = ?", [s.id], { batas_at: sekarangMysql(new Date(baru)) });
  await catatLog(k, "perpanjang_pos", "sesi_kas", s.id as string, null, { menit: a.p_menit, alasan: a.p_alasan });
  return null;
}

/** minta_tablet_pos(p_outlet, p_nama, p_rahasia) */
export async function mintaTabletPos(k: Konteks, a: { p_outlet: string; p_nama: string | null; p_rahasia: string | null }) {
  if (!k.uid || !((await peranDiOutlet(k, a.p_outlet, ["kasir", "barista", "spv"])) || (await punyaPeran(k, ["owner", "hrd", "admin_gudang", "admin_pusat"])))) throw new GalatRpc("Tidak diizinkan");
  if (trim(a.p_nama).length < 3 || [...(a.p_rahasia ?? "")].length < 40) throw new GalatRpc("Nama/identitas perangkat tidak valid");
  const h = sha256(a.p_rahasia!);
  const ada = await satu(k, "SELECT perangkat_id FROM matur_internal__pos_perangkat_rahasia WHERE hash = ?", [h]);
  if (ada) return ada.perangkat_id as string;
  const id = (await sisip(k, "pos_perangkat", { outlet_id: a.p_outlet, nama: potong(trim(a.p_nama), 100), diminta_oleh: k.uid })).id as string;
  await sisip(k, "matur_internal__pos_perangkat_rahasia", { perangkat_id: id, hash: h });
  return id;
}

const PINDAH_PG_RUSAK = true;
const outletPindah = async (k: Konteks, id: string) =>
  ((await satu(k, "SELECT s.outlet_id FROM matur_internal__pos_pindah p JOIN sesi_kas s ON s.id = p.sesi_id WHERE p.id = ?", [id]))?.outlet_id as string) ?? null;

/** minta_pindah_pos(p_sesi, p_rahasia, p_nama, p_info, p_alasan) */
export async function mintaPindahPos(k: Konteks, a: { p_sesi: string; p_rahasia: string | null; p_nama: string | null; p_info: string | null; p_alasan: string | null }) {
  await jagaAdminOutlet(k, ((await satu(k, "SELECT outlet_id FROM sesi_kas WHERE id = ?", [a.p_sesi]))?.outlet_id as string) ?? null);
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Hanya admin perangkat");
  if (trim(a.p_alasan).length < 5 || trim(a.p_nama).length < 3 || [...(a.p_rahasia ?? "")].length < 40) throw new GalatRpc("Isi nama perangkat dan alasan minimal 5 karakter");
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? AND ditutup_at IS NULL FOR UPDATE", [a.p_sesi]);
  if (!s || !Number(s.pos_tim)) throw new GalatRpc("Pindah hanya untuk sesi POS tim yang masih terbuka. Sesi lama perlu pemeriksaan Owner/SPV");
  let target = await satu(k, "SELECT d.* FROM pos_perangkat d JOIN matur_internal__pos_perangkat_rahasia r ON r.perangkat_id = d.id WHERE r.hash = ?", [sha256(a.p_rahasia!)]);
  if (target && target.outlet_id !== s.outlet_id) throw new GalatRpc("Perangkat ini terdaftar pada outlet lain");
  if (!target) { const rid = await mintaTabletPos(k, { p_outlet: s.outlet_id as string, p_nama: a.p_nama, p_rahasia: a.p_rahasia }); target = await satu(k, "SELECT * FROM pos_perangkat WHERE id = ?", [rid]); }
  if (target!.id === s.perangkat_id) throw new GalatRpc("Sesi sudah berada di perangkat ini");
  const lama = await satu(k, "SELECT id, tujuan_id FROM matur_internal__pos_pindah WHERE sesi_id = ? AND selesai_at IS NULL AND batal_at IS NULL", [s.id]);
  if (lama) { if (lama.tujuan_id === target!.id) return { id: lama.id, ulang: true }; throw new GalatRpc("Sudah ada permintaan pindah yang belum selesai"); }
  const kini = sekarangMysql(new Date());
  const mx = (await satu(k, "SELECT MAX(sampai_at) m FROM matur_internal__pos_izin WHERE sesi_id = ? AND perangkat_id = ?", [s.id, s.perangkat_id]))?.m;
  const batas = mx != null && String(mx) > kini ? String(mx) : kini;
  const rid = (await sisip(k, "matur_internal__pos_pindah", { sesi_id: s.id, asal_id: s.perangkat_id, tujuan_id: target!.id, admin_id: k.uid, alasan: potong(trim(a.p_alasan), 1000), aman_at: batas })).id as string;
  await k.c.query("UPDATE matur_internal__pos_izin SET ditarik_at = COALESCE(ditarik_at, ?) WHERE sesi_id = ? AND perangkat_id = ?", [kini, s.id, s.perangkat_id]);
  await ubah(k, "pos_perangkat", "id = ?", [target!.id], { nama: potong(trim(a.p_nama), 100), info_perangkat: potong(a.p_info, 300), diubah_at: kini });
  const amanJson = new Date(utc(batas)).toISOString().replace("Z", "+00:00");
  await catatLog(k, "minta_pindah_pos", "sesi_kas", s.id as string, null, { permintaan: rid, asal: s.perangkat_id ?? null, tujuan: target!.id, alasan: a.p_alasan, aman_at: amanJson });
  return { id: rid, aman_at: amanJson };
}

/** selesaikan_pindah_pos(p_id, p_rahasia, p_akui) */
export async function selesaikanPindahPos(k: Konteks, a: { p_id: string; p_rahasia: string | null; p_akui: boolean | null }) {
  // Setara produksi: subkueri pemeriksaan outlet di fungsi PG memakai alias `s` yang bentrok dengan variabel plpgsql `s`,
  // sehingga PostgreSQL SELALU menolak sebelum logika apa pun berjalan (fitur pindah perangkat lama tidak terpakai).
  // Sengaja ditiru agar perilaku tidak berubah diam-diam; perbaikan menunggu keputusan pemilik.
  if (PINDAH_PG_RUSAK) throw new GalatRpc('column reference "s.id" is ambiguous');
  await jagaAdminOutlet(k, await outletPindah(k, a.p_id));
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Hanya admin perangkat");
  const tid = (await satu(k, "SELECT sesi_id FROM matur_internal__pos_pindah WHERE id = ?", [a.p_id]))?.sesi_id ?? null;
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [tid]);
  const r = await satu(k, "SELECT * FROM matur_internal__pos_pindah WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!r || !s) throw new GalatRpc("Permintaan tidak tersedia");
  if (a.p_rahasia == null || !(await satu(k, "SELECT 1 FROM matur_internal__pos_perangkat_rahasia WHERE perangkat_id = ? AND hash = ?", [r.tujuan_id, sha256(a.p_rahasia)]))) throw new GalatRpc("Selesaikan dari perangkat tujuan yang sama");
  if (r.batal_at != null) throw new GalatRpc("Permintaan sudah dibatalkan");
  if (r.selesai_at != null) return null;
  if (s.ditutup_at != null || (s.perangkat_id != null && r.asal_id != null && s.perangkat_id !== r.asal_id)) throw new GalatRpc("Sesi berubah atau sudah ditutup");
  const kini = sekarangMysql(new Date());
  if (r.bersih_at == null && kini < String(r.aman_at)) throw new GalatRpc("Tunggu perangkat lama mengunci dan menyinkronkan antrean, atau tunggu izin offline berakhir");
  if (r.bersih_at == null && !a.p_akui) throw new GalatRpc("Konfirmasi pemeriksaan antrean lama yang belum diketahui");
  await ubah(k, "sesi_kas", "id = ?", [s.id], { perangkat_id: r.tujuan_id });
  await ubah(k, "pos_perangkat", "id = ?", [r.asal_id], { status: "dicabut", diubah_at: kini });
  await ubah(k, "pos_perangkat", "id = ?", [r.tujuan_id], { status: "aktif", disetujui_oleh: k.uid, diubah_at: kini });
  const akun = (await satu(k, "SELECT akun_id FROM pos_perangkat WHERE id = ? AND akun_id IS NOT NULL", [r.tujuan_id]))?.akun_id;
  if (akun != null) await ubah(k, "pengguna", "id = ? AND akun_tablet", [akun], { status: "aktif" });
  await k.c.query("UPDATE matur_internal__pos_pindah SET selesai_at = ?, risiko_diakui = ? WHERE id = ?", [kini, r.bersih_at == null ? 1 : 0, r.id]);
  await catatLog(k, "pindah_pos", "sesi_kas", s.id as string, null, { asal: r.asal_id ?? null, tujuan: r.tujuan_id, permintaan: r.id, alasan: r.alasan, antrean_belum_diketahui: r.bersih_at == null });
  return null;
}

/** batal_pindah_pos(p_id, p_alasan) */
export async function batalPindahPos(k: Konteks, a: { p_id: string; p_alasan: string | null }) {
  await jagaAdminOutlet(k, await outletPindah(k, a.p_id));
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Hanya admin perangkat");
  if (trim(a.p_alasan).length < 5) throw new GalatRpc("Alasan minimal 5 karakter");
  const sid = (await satu(k, "SELECT sesi_id FROM matur_internal__pos_pindah WHERE id = ?", [a.p_id]))?.sesi_id ?? null;
  await q(k, "SELECT 1 FROM sesi_kas WHERE id = ? FOR UPDATE", [sid]);
  const r = await satu(k, "SELECT * FROM matur_internal__pos_pindah WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!r || r.selesai_at != null) throw new GalatRpc("Permintaan sudah selesai/tidak tersedia");
  await k.c.query("UPDATE matur_internal__pos_pindah SET batal_at = COALESCE(batal_at, ?) WHERE id = ?", [sekarangMysql(new Date()), a.p_id]);
  await catatLog(k, "batal_pindah_pos", "sesi_kas", sid as string, null, { permintaan: a.p_id, alasan: a.p_alasan });
  return null;
}

/** tutup_pos_lama(p_sesi, p_aktual, p_alasan) */
export async function tutupPosLama(k: Konteks, a: { p_sesi: string; p_aktual: number | null; p_alasan: string | null }) {
  await jagaAdminOutlet(k, ((await satu(k, "SELECT outlet_id FROM sesi_kas WHERE id = ?", [a.p_sesi]))?.outlet_id as string) ?? null);
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? AND NOT pos_tim AND ditutup_at IS NULL FOR UPDATE", [a.p_sesi]);
  if (!k.uid || !s || !((await punyaPeran(k, ["owner"])) || (await peranDiOutlet(k, s.outlet_id as string, ["spv"])))) throw new GalatRpc("Hanya SPV outlet/Owner");
  if (a.p_aktual == null || a.p_aktual < 0 || trim(a.p_alasan).length < 3) throw new GalatRpc("Uang fisik dan alasan wajib");
  const h = (await kasRingkas(k, s.id as string))!;
  const harus = h.seharusnya == null ? null : Number(h.seharusnya), modal = s.modal_laci == null ? null : Number(s.modal_laci);
  await ubah(k, "sesi_kas", "id = ?", [s.id], {
    ditutup_at: sekarangMysql(new Date()), ditutup_oleh: k.uid, fisik_akhir: a.p_aktual, kas_seharusnya: harus, setoran: modal == null ? null : a.p_aktual - modal,
    seharusnya: harus == null || modal == null ? null : harus - modal, selisih: harus == null ? null : a.p_aktual - harus, catatan_tutup: a.p_alasan,
  });
  await catatLog(k, "tutup_pos_lama", "sesi_kas", s.id as string, null, { ...h, aktual: a.p_aktual, alasan: a.p_alasan });
  return null;
}

export type { Json };
