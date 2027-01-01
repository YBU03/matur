// M1: port RPC pengguna, profil & PIN staf (definisi PostgreSQL = salinan lokal = produksi kecuali disebut).
import { catatUbah } from "../siaran";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { bolehOutlet, pengelolaStaf, punyaPeran, stafOutlet } from "./izin";
import { profilKurang } from "./penjualan";
import { catatLog, keJsonPg, kunci, urutNama } from "./umum";
import { bacaRahasia, buatRahasia, ubahRahasia } from "../rahasia";
import { hapus, sisip, ubah } from "./tulis";
void bolehOutlet;

type Json = Record<string, unknown>;
const kosongNull = (v: unknown) => { const s = v == null ? "" : String(v); return s === "" ? null : s; };
const trimNull = (v: unknown) => { if (v == null) return null; const s = String(v).trim(); return s === "" ? null : s; };
/** crypt(x, gen_salt('bf')) pgcrypto: bcrypt cost 6, awalan $2a$. */
export const cryptBf = (x: string) => bcrypt.hashSync(x, bcrypt.genSaltSync(6)).replace(/^\$2b\$/, "$2a$");
const PERAN_STAF = ["kasir", "barista", "spv", "admin_gudang", "hrd", "finance", "admin_pusat"];

/** Daftar peran unik (array(select distinct peran::text)) — urutan enum peran di PG. */
async function daftarPeran(k: Konteks, uid: string) {
  const r = await q(k, "SELECT DISTINCT CAST(peran AS CHAR) peran FROM penugasan WHERE pengguna_id = ? ORDER BY CAST(peran AS CHAR)", [uid]);
  return r.map((x) => String(x.peran));
}

// ---------------- baca ----------------
/** akun_tanpa_karyawan() */
export async function akunTanpaKaryawan(k: Konteks) {
  if (!(await punyaPeran(k, ["owner", "hrd"]))) return [];
  const r = await q(k, `SELECT u.id, u.nama, u.email FROM pengguna u WHERE u.status = 'aktif'
    AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.peran IN (?))
    AND NOT EXISTS (SELECT 1 FROM karyawan x WHERE x.pengguna_id = u.id AND x.deleted_at IS NULL)`, [PERAN_STAF]);
  r.sort((a, b) => urutNama(a.nama, b.nama));
  return Promise.all(r.map(async (u) => ({ id: u.id, nama: u.nama, email: u.email, peran: await daftarPeran(k, u.id) })));
}

/** info_akun_karyawan() */
export async function infoAkunKaryawan(k: Konteks) {
  if (!(await punyaPeran(k, ["owner", "hrd"]))) return [];
  const r = await q(k, `SELECT x.id karyawan_id, u.id pengguna_id, u.email, u.status,
      (u.pin_hash IS NOT NULL OR EXISTS (SELECT 1 FROM matur_internal__pos_pin p WHERE p.pengguna_id = u.id AND p.pin_hash IS NOT NULL)) ada_pin
    FROM karyawan x LEFT JOIN pengguna u ON u.id = x.pengguna_id WHERE x.deleted_at IS NULL AND x.mode = 'asli'`);
  return Promise.all(r.map(async (x) => ({ karyawan_id: x.karyawan_id, pengguna_id: x.pengguna_id, email: x.email,
    ada_pin: x.pengguna_id == null ? null : Boolean(Number(x.ada_pin)), peran: x.pengguna_id == null ? [] : await daftarPeran(k, x.pengguna_id), status: x.status })));
}

/** daftar_profil_karyawan() */
export async function daftarProfilKaryawan(k: Konteks) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_pusat"]))) return [];
  const us = await q(k, `SELECT u.id, u.nama, u.no_hp FROM pengguna u WHERE u.status = 'aktif' AND NOT u.akun_tablet
    AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.peran IN ('kasir','barista','spv'))`);
  us.sort((a, b) => urutNama(a.nama, b.nama));
  const out = [];
  for (const u of us) {
    const tugas = await q(k, "SELECT DISTINCT o.nama outlet, t.peran FROM penugasan t JOIN outlet o ON o.id = t.outlet_id WHERE t.pengguna_id = ? AND t.peran IN ('kasir','barista','spv')", [u.id]);
    const p = await satu(k, "SELECT * FROM profil_karyawan WHERE pengguna_id = ?", [u.id]);
    const profil = p ? keJsonPg("profil_karyawan", p) : null;
    if (profil) delete profil.pengguna_id;
    out.push({ id: u.id, nama: u.nama, no_hp: u.no_hp,
      tugas: tugas.length ? tugas.map((t) => ({ outlet: t.outlet, peran: t.peran })) : null,
      profil, kurang: await profilKurang(k, { p_uid: u.id }) });
  }
  return out;
}

/** lihat_pos_pin(p_uid) */
export async function lihatPosPin(k: Konteks, { p_uid }: { p_uid: string }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya admin PIN");
  const r = await satu(k, "SELECT secret_id FROM matur_internal__pos_pin WHERE pengguna_id = ?", [p_uid]);
  const pin = await bacaRahasia(k.c, r?.secret_id as string | undefined);
  if (pin == null) throw new GalatRpc("PIN lama tidak dapat ditampilkan. Tetapkan PIN baru dahulu.");
  await catatLog(k, "lihat_pin", "pos_staf", p_uid, null, null);
  return pin;
}

// ---------------- tulis ----------------
/** atur_password(p_uid, p_password) */
export async function aturPassword(k: Konteks, { p_uid, p_password }: { p_uid: string; p_password: string }) {
  if (!((await punyaPeran(k, ["owner"])) || p_uid === k.uid || ((await pengelolaStaf(k)) && (await stafOutlet(k, p_uid))))) throw new GalatRpc("Tidak diizinkan");
  await k.c.query("UPDATE akun SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [cryptBf(p_password), p_uid]);
  return null;
}

/** hubungkan_akun_karyawan(p_karyawan, p_uid) */
export async function hubungkanAkunKaryawan(k: Konteks, { p_karyawan, p_uid }: { p_karyawan: string; p_uid: string | null }) {
  if (!(await punyaPeran(k, ["owner", "hrd"]))) throw new GalatRpc("Hanya HRD/Owner");
  if (p_uid != null && (await satu(k, "SELECT 1 FROM karyawan WHERE pengguna_id = ? AND id <> ? AND deleted_at IS NULL", [p_uid, p_karyawan]))) throw new GalatRpc("Akun ini sudah terhubung ke karyawan lain");
  await ubah(k, "karyawan", "id = ?", [p_karyawan], { pengguna_id: p_uid });
  return null;
}

/** ubah_profil(p_nama, p_hp) */
export async function ubahProfil(k: Konteks, { p_nama, p_hp }: { p_nama: string | null; p_hp: string | null }) {
  if (!k.uid) throw new GalatRpc("Belum login");
  const nama = (p_nama ?? "").trim();
  if ([...nama].length < 2) throw new GalatRpc("Nama minimal 2 huruf");
  const hp = [...(p_hp ?? "").replace(/[^0-9+]/g, "")].slice(0, 20).join("");
  const r = await ubah(k, "pengguna", "id = ? AND status = 'aktif'", [k.uid], { nama: [...nama].slice(0, 100).join(""), no_hp: hp === "" ? null : hp });
  if (!r.length) throw new GalatRpc("Akun tidak aktif");
  return null;
}

/** simpan_profil_karyawan(p) */
export async function simpanProfilKaryawan(k: Konteks, { p }: { p: Json }) {
  const uid = k.uid;
  if (!uid) throw new GalatRpc("Masuk dahulu");
  const foto = kosongNull(p.foto_path);
  if (foto != null && foto.split("/")[0] !== uid) throw new GalatRpc("Foto tidak valid");
  await k.c.query("INSERT IGNORE INTO profil_karyawan (pengguna_id) VALUES (?)", [uid]);
  const tgl = kosongNull(p.tgl_lahir);
  if (tgl != null && !/^\d{4}-\d{2}-\d{2}$/.test(tgl)) throw new GalatRpc(`invalid input syntax for type date: "${tgl}"`);
  await k.c.query(`UPDATE profil_karyawan SET foto_path = COALESCE(?, foto_path), jenis_kelamin = ?, tempat_lahir = ?, tgl_lahir = ?, alamat_ktp = ?, alamat_domisili = ?,
    maps_url = ?, darurat_nama = ?, darurat_hubungan = ?, darurat_hp = ?, updated_at = UTC_TIMESTAMP(6) WHERE pengguna_id = ?`,
    [foto, kosongNull(p.jenis_kelamin), trimNull(p.tempat_lahir), tgl, trimNull(p.alamat_ktp), trimNull(p.alamat_domisili), trimNull(p.maps_url), trimNull(p.darurat_nama), trimNull(p.darurat_hubungan), trimNull(p.darurat_hp), uid]);
  if ("no_hp" in p) await ubah(k, "pengguna", "id = ?", [uid], { no_hp: trimNull(p.no_hp) });
  return profilKurang(k, { p_uid: uid });
}

/** pengguna_internal.boleh_edit(uid) */
async function bolehEdit(k: Konteks, uid: string) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat"]))) return false;
  if (!(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status <> 'dihapus' AND NOT akun_tablet", [uid]))) return false;
  return (await punyaPeran(k, ["owner"])) || !(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran = 'owner'", [uid]));
}

/**
 * edit_profil_admin(uid, sebelum, p). `adaFoto(bucket, nama)` menggantikan cek storage.objects (penyimpanan file = M5).
 */
export async function editProfilAdmin(k: Konteks, { uid, sebelum, p }: { uid: string; sebelum: Json; p: Json }, adaFoto: (bucket: string, nama: string) => Promise<boolean> = async () => false) {
  if (!(await bolehEdit(k, uid))) throw new GalatRpc("Anda tidak dapat mengedit profil ini");
  const u = await satu(k, "SELECT nama, no_hp FROM pengguna WHERE id = ? FOR UPDATE", [uid]);
  const lama = { nama: u?.nama ?? null, no_hp: u?.no_hp ?? null };
  if (JSON.stringify(Object.entries(lama).sort()) !== JSON.stringify(Object.entries(sebelum ?? {}).sort())) throw new GalatRpc("Data sudah berubah. Muat ulang sebelum menyimpan");
  const pj = (x: unknown) => (x == null ? 0 : [...String(x)].length);
  if (String(p.nama ?? "").trim() === "" || pj(p.nama) > 120 || pj(p.no_hp) > 30 || pj(p.alamat_ktp) > 2000 || pj(p.alamat_domisili) > 2000) throw new GalatRpc("Nama/HP/alamat tidak valid");
  const foto = kosongNull(p.foto_path);
  if (foto != null && (foto.split("/")[0] !== uid || !(await adaFoto("profil", foto)))) throw new GalatRpc("Foto tidak valid");
  await k.c.query("INSERT IGNORE INTO profil_karyawan (pengguna_id) VALUES (?)", [uid]);
  const prof = await satu(k, "SELECT * FROM profil_karyawan WHERE pengguna_id = ? FOR UPDATE", [uid]);
  await ubah(k, "pengguna", "id = ?", [uid], { nama: String(p.nama).trim(), no_hp: trimNull(p.no_hp) });
  await k.c.query("UPDATE profil_karyawan SET foto_path = COALESCE(?, foto_path), alamat_ktp = ?, alamat_domisili = ?, updated_at = UTC_TIMESTAMP(6) WHERE pengguna_id = ?",
    [foto, trimNull(p.alamat_ktp), trimNull(p.alamat_domisili), uid]);
  await catatLog(k, "edit_profil_admin", "pengguna", uid, { ...lama, foto_path: prof?.foto_path ?? null, alamat_ktp: prof?.alamat_ktp ?? null, alamat_domisili: prof?.alamat_domisili ?? null }, p);
  return null;
}

/** setujui_staf(p_uid, p_peran, p_outlet) */
export async function setujuiStaf(k: Konteks, { p_uid, p_peran, p_outlet }: { p_uid: string; p_peran: string | null; p_outlet: string | null }) {
  if (!(await pengelolaStaf(k))) throw new GalatRpc("Tidak diizinkan");
  if (p_peran == null || !["kasir", "barista"].includes(p_peran)) throw new GalatRpc("Hanya peran Kasir atau Barista");
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [p_outlet]))) throw new GalatRpc("Pilih outlet aktif");
  const hrd = await punyaPeran(k, ["hrd"]);
  const ok = await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'menunggu' AND NOT akun_tablet AND (? OR JSON_UNQUOTE(JSON_EXTRACT(permintaan, '$.jenis')) = 'staf_outlet') FOR UPDATE", [p_uid, hrd]);
  if (!ok || (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ?", [p_uid]))) throw new GalatRpc("Pendaftar sudah diproses atau tidak diizinkan");
  await ubah(k, "pengguna", "id = ?", [p_uid], { status: "aktif" });
  await sisip(k, "penugasan", { pengguna_id: p_uid, peran: p_peran, outlet_id: p_outlet });
  return null;
}

/** atur_void_pin(p_outlet, p_aktif) */
export async function aturVoidPin(k: Konteks, { p_outlet, p_aktif }: { p_outlet: string; p_aktif: boolean | null }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/HRD/Admin Gudang");
  if (!(await ubah(k, "outlet", "id = ? AND deleted_at IS NULL", [p_outlet], { void_wajib_pin: p_aktif ?? false })).length) throw new GalatRpc("Outlet tidak ditemukan");
  await catatLog(k, "atur_void_pin", "outlet", p_outlet, null, { void_wajib_pin: p_aktif });
  return null;
}

/** atur_pos_pin(p_uid, p_kode, p_pin) */
export async function aturPosPin(k: Konteks, { p_uid, p_kode, p_pin }: { p_uid: string; p_kode: string | null; p_pin: string | null }) {
  const kode = p_kode == null ? null : p_kode.trim().toLowerCase();
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "admin_gudang"]))) throw new GalatRpc("Hanya HRD, Admin Gudang atau Owner");
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('kasir','barista','spv')", [p_uid])) || (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('owner','hrd','admin_pusat','finance','admin_gudang')", [p_uid]))) throw new GalatRpc("Hanya PIN staf outlet");
  if (p_pin == null || !/^[0-9]{4,6}$/.test(p_pin) || kode == null || !/^[a-z0-9._-]{3,60}$/.test(kode)) throw new GalatRpc("Kode 3–60 huruf/angka; PIN 4–6 angka");
  await kunci(k, "pin:" + p_uid);
  const ada = await satu(k, "SELECT * FROM matur_internal__pos_pin WHERE pengguna_id = ? FOR UPDATE", [p_uid]);
  let rahasia = (ada?.secret_id as string | null) ?? null;
  if (rahasia == null) rahasia = await buatRahasia(k.c, p_pin, "pos-pin:" + p_uid, "PIN POS; hanya RPC admin berotorisasi");
  else await ubahRahasia(k.c, rahasia, p_pin);
  if (ada && (await satu(k, "SELECT 1 FROM matur_internal__pos_pin WHERE kode = ? AND pengguna_id <> ?", [kode, p_uid]))) throw new GalatRpc('duplicate key value violates unique constraint "pos_pin_kode_key"');
  await k.c.query(`INSERT INTO matur_internal__pos_pin (pengguna_id, kode, pin_hash, secret_id, diubah_oleh) VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE kode = VALUES(kode), pin_hash = VALUES(pin_hash), secret_id = VALUES(secret_id), diubah_oleh = VALUES(diubah_oleh), diubah_at = UTC_TIMESTAMP(6)`,
    [p_uid, kode, cryptBf(p_pin), rahasia, k.uid]);
  await catatLog(k, "atur_pin", "pos_staf", p_uid, null, { kode });
  return null;
}

/** atur_pin(p_uid, p_rahasia) — format p_rahasia "pin:<PIN>:<pepper>". */
export async function aturPin(k: Konteks, { p_uid, p_rahasia }: { p_uid: string; p_rahasia: string }) {
  if (!k.uid) throw new GalatRpc("Masuk dahulu");
  const kode = (await satu(k, "SELECT kode FROM matur_internal__pos_pin WHERE pengguna_id = ?", [p_uid]))?.kode as string | undefined;
  return aturPosPin(k, { p_uid, p_kode: kode ?? "staf-" + p_uid.replace(/-/g, ""), p_pin: String(p_rahasia ?? "").split(":")[1] ?? "" });
}

/** edit_penugasan_pengguna(p_id, p_sebelum, p_peran, p_outlet) — fungsi INVOKER: tulis juga dibatasi kebijakan penugasan. */
export async function editPenugasanPengguna(k: Konteks, { p_id, p_sebelum, p_peran, p_outlet }: { p_id: string; p_sebelum: Json; p_peran: string | null; p_outlet: string | null }) {
  if (!k.uid) throw new GalatRpc("Silakan login");
  if (p_peran == null || p_peran === "tablet") throw new GalatRpc("Pilih peran akun pribadi");
  const { aman } = await import("./dasar");
  const lama = await satu(k, `SELECT * FROM ${aman("penugasan")} t WHERE id = ?`, [p_id]);
  if (!lama) throw new GalatRpc("Akses tidak tersedia atau tidak diizinkan");
  if (lama.pengguna_id === k.uid || lama.peran === "owner") throw new GalatRpc("Akses sendiri dan peran Owner dilindungi");
  if (String(lama.peran) !== (p_sebelum?.peran == null ? null : String(p_sebelum.peran)) || (lama.outlet_id ?? null) !== ((p_sebelum?.outlet_id as string) ?? null)) throw new GalatRpc("Akses sudah berubah. Muat ulang sebelum mengedit");
  if (["owner", "finance", "hrd", "admin_pusat", "admin_gudang", "marketing"].includes(p_peran)) {
    if (p_outlet != null) throw new GalatRpc("Peran pusat memakai semua outlet");
  } else if (p_peran !== "pemantau_pos" && p_outlet == null) throw new GalatRpc("Pilih outlet untuk peran ini");
  if (p_outlet != null && !(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [p_outlet]))) throw new GalatRpc("Outlet tidak tersedia");
  await kunci(k, "pengguna:" + lama.pengguna_id);
  if (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND id <> ? AND peran = ? AND outlet_id <=> ?", [lama.pengguna_id, p_id, p_peran, p_outlet])) throw new GalatRpc("Akses peran dan outlet ini sudah ada");
  const { bolehTulis } = await import("../akses");
  if (!(await bolehTulis(k.c, "penugasan", "UPDATE", lama))) throw new GalatRpc("Tidak diizinkan atau akses sudah berubah");
  const baru = { ...lama, peran: p_peran, outlet_id: p_outlet };
  if (!(await bolehTulis(k.c, "penugasan", "INSERT", baru))) throw new GalatRpc('new row violates row-level security policy for table "penugasan"');
  // PG: DELETE … RETURNING lalu INSERT baris yang sama dengan peran/outlet baru (log purge + create).
  const dihapus = await hapus(k, "penugasan", "id = ? AND peran = ? AND outlet_id <=> ?", [p_id, lama.peran, lama.outlet_id]);
  if (dihapus.length !== 1) throw new GalatRpc("Tidak diizinkan atau akses sudah berubah");
  await sisip(k, "penugasan", baru);
  return null;
}

/** hapus_pengguna(p_uid) */
export async function hapusPengguna(k: Konteks, { p_uid }: { p_uid: string }) {
  if (!(await satu(k, "SELECT 1 FROM penugasan t JOIN pengguna p ON p.id = t.pengguna_id WHERE t.pengguna_id = ? AND t.peran = 'owner' AND p.status = 'aktif'", [k.uid]))) throw new GalatRpc("Hanya Owner yang bisa menghapus pengguna");
  if (p_uid === k.uid) throw new GalatRpc("Tidak bisa menghapus akun sendiri");
  const target = await satu(k, "SELECT * FROM pengguna WHERE id = ? FOR UPDATE", [p_uid]);
  if (!target || target.status === "dihapus") throw new GalatRpc("Pengguna sudah dihapus atau tidak ditemukan");
  if (Number(target.akun_tablet)) throw new GalatRpc("Akun perangkat POS tidak bisa dihapus melalui menu pengguna");
  if (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran = 'owner'", [p_uid])) throw new GalatRpc("Akun Owner tidak bisa dihapus");
  // Semua FK ke pengguna (kecuali penugasan) dihitung sebagai riwayat yang wajib dipertahankan.
  const fk = await q(k, `SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.KEY_COLUMN_USAGE
    WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = 'pengguna' AND REFERENCED_COLUMN_NAME = 'id' AND TABLE_NAME <> 'penugasan'`);
  let riwayat = false;
  for (const r of fk) if (await satu(k, `SELECT 1 FROM \`${r.t}\` WHERE \`${r.c}\` = ? LIMIT 1`, [p_uid])) { riwayat = true; break; }
  let hasil: string;
  if (riwayat) {
    await hapus(k, "penugasan", "pengguna_id = ?", [p_uid]);
    await ubah(k, "outlet", "spv_id = ?", [p_uid], { spv_id: null });
    await ubah(k, "outlet", "pj_laporan_id = ?", [p_uid], { pj_laporan_id: null });
    await ubah(k, "pengguna", "id = ?", [p_uid], { status: "dihapus", email: null, no_hp: null });
    await k.c.query("UPDATE akun SET email = ?, banned_until = '9999-12-31 23:59:59.999999' WHERE id = ?", [`dihapus+${p_uid}@hapus.matur.id`, p_uid]);
    await k.c.query("UPDATE sesi_login SET dicabut_at = UTC_TIMESTAMP(6) WHERE akun_id = ? AND dicabut_at IS NULL", [p_uid]);
    hasil = "diarsipkan";
  } else {
    // auth.users ON DELETE CASCADE → pengguna → (cascade FK MySQL yang sama dengan PG).
    await hapus(k, "penugasan", "pengguna_id = ?", [p_uid]); // cascade PG ikut memicu log purge penugasan
    await k.c.query("DELETE FROM pengguna WHERE id = ?", [p_uid]);
    await catatUbah(k, "pengguna", { id: p_uid }, null);
    await k.c.query("DELETE FROM sesi_login WHERE akun_id = ?", [p_uid]);
    await k.c.query("DELETE FROM akun WHERE id = ?", [p_uid]);
    hasil = "dihapus";
  }
  await catatLog(k, "hapus_pengguna", "pengguna", p_uid, null, { hasil, riwayat_dipertahankan: riwayat });
  return hasil;
}

// ---------------- pembuatan & persetujuan akun ----------------
/** trim() PostgreSQL: hanya spasi. */
export const trimPg = (v: unknown) => String(v ?? "").replace(/^ +| +$/g, "");
/** length() PostgreSQL: jumlah karakter (code point). */
export const panjang = (v: unknown) => [...String(v ?? "")].length;
const kiri = (v: string, nn: number) => [...v].slice(0, nn).join("");
const META_APP = { provider: "email", providers: ["email"] };

/** INSERT auth.users (+ auth.identities, tidak ada padanan di MySQL) → tabel akun. */
export async function sisipAkun(k: Konteks, id: string, email: string | null, password: string, nama: string) {
  await k.c.query(`INSERT INTO akun (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    VALUES (?, ?, ?, UTC_TIMESTAMP(6), ?, ?, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))`, [id, email, cryptBf(password), JSON.stringify(META_APP), JSON.stringify({ nama })]);
}

/** buat_pengguna(p_email, p_password, p_nama, p_peran, p_outlet) — definisi produksi. */
export async function buatPengguna(k: Konteks, a: { p_email: string; p_password: string; p_nama: string; p_peran: string; p_outlet: string | null }) {
  const boleh = (await punyaPeran(k, ["owner"])) || ((await pengelolaStaf(k)) && ["kasir", "barista"].includes(a.p_peran))
    || ((await punyaPeran(k, ["hrd"])) && ["kasir", "barista", "spv"].includes(a.p_peran));
  if (!boleh) throw new GalatRpc("Tidak diizinkan membuat akun dengan peran ini");
  const email = a.p_email == null ? null : String(a.p_email).toLowerCase();
  if (await satu(k, "SELECT 1 FROM akun WHERE email = ?", [email])) throw new GalatRpc("Email/kode sudah dipakai");
  const uid = randomUUID();
  await sisipAkun(k, uid, email, a.p_password, a.p_nama);
  await sisip(k, "pengguna", { id: uid, nama: a.p_nama, email });
  await sisip(k, "penugasan", { pengguna_id: uid, peran: a.p_peran, outlet_id: a.p_outlet ?? null });
  return uid;
}

/** daftar_akun(p_nama, p_email, p_hp, p_password, p_permintaan) — pendaftaran mandiri (tamu); definisi produksi. */
export async function daftarAkun(k: Konteks, a: { p_nama: string | null; p_email: string | null; p_hp: string | null; p_password: string | null; p_permintaan: Json | null }) {
  if (panjang(trimPg(a.p_nama)) < 2 || panjang(a.p_nama) > 100) throw new GalatRpc("Nama wajib diisi");
  const email = a.p_email == null ? null : trimPg(a.p_email).toLowerCase();
  if (email != null && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || panjang(email) > 200 || email.endsWith("@pin.matur.id")))
    throw new GalatRpc("Format email tidak valid");
  if (panjang(a.p_password) < 8 || panjang(a.p_password) > 72) throw new GalatRpc("Password minimal 8 karakter");
  await kunci(k, "daftar_akun");
  if (await satu(k, "SELECT 1 FROM akun WHERE email = ?", [email])) throw new GalatRpc("Email sudah terdaftar");
  const owner = !(await satu(k, "SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id WHERE t.peran = 'owner' AND u.status = 'aktif'"));
  const uid = randomUUID();
  const nama = trimPg(a.p_nama);
  await sisipAkun(k, uid, email, String(a.p_password), nama);
  const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
  const catatan = teks(a.p_permintaan?.catatan);
  const permintaan: Json = {};
  if (catatan != null) permintaan.catatan = kiri(catatan, 300);
  if (teks(a.p_permintaan?.jenis) === "staf_outlet") permintaan.jenis = "staf_outlet";
  const hp = kiri(trimPg(a.p_hp), 20);
  await sisip(k, "pengguna", { id: uid, nama, email, no_hp: hp === "" ? null : hp, status: owner ? "aktif" : "menunggu", permintaan });
  if (owner) {
    await sisip(k, "penugasan", { pengguna_id: uid, peran: "owner", outlet_id: null });
    await sisip(k, "penugasan", { pengguna_id: uid, peran: "admin_pusat", outlet_id: null });
  }
  return null;
}

const PERAN_TANPA_OUTLET = ["owner", "finance", "hrd", "admin_pusat", "admin_gudang", "marketing", "pemantau_pos"];
const PERAN_GLOBAL = ["owner", "finance", "hrd", "admin_pusat", "admin_gudang", "marketing"];
/** setujui_pengguna(p_uid, p_peran, p_outlet) */
export async function setujuiPengguna(k: Konteks, a: { p_uid: string; p_peran: string; p_outlet: string | null }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  if (a.p_peran === "owner" && !(await punyaPeran(k, ["owner"]))) throw new GalatRpc("Hanya Owner yang bisa memberi peran Owner");
  const u = await satu(k, "SELECT * FROM pengguna WHERE id = ?", [a.p_uid]);
  if (!u) throw new GalatRpc("Pengguna tidak ditemukan");
  let outlet = a.p_outlet ?? null;
  if (!PERAN_TANPA_OUTLET.includes(a.p_peran) && outlet == null) throw new GalatRpc("Peran ini wajib memilih outlet");
  await ubah(k, "pengguna", "id = ?", [a.p_uid], { status: "aktif" });
  if (PERAN_GLOBAL.includes(a.p_peran)) outlet = null;
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran = ? AND outlet_id <=> ?", [a.p_uid, a.p_peran, outlet])))
    await sisip(k, "penugasan", { pengguna_id: a.p_uid, peran: a.p_peran, outlet_id: outlet });
  if (a.p_peran === "mitra" && !(await satu(k, "SELECT 1 FROM mitra WHERE pengguna_id = ?", [a.p_uid])))
    await sisip(k, "mitra", { pengguna_id: a.p_uid, nama: u.nama, email: u.email, no_hp: u.no_hp });
  return null;
}
