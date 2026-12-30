// M2 batch A: port RPC pengaturan POS & akses akun outlet (alur shift, modal, posisi jadwal, QRIS, struk,
// tampil dashboard, akses/sandi akun outlet). Definisi PostgreSQL = produksi (sidik sama, 31 Des 2026).
import { randomUUID } from "node:crypto";
import { GalatRpc, keUtcMikro, satu, type Konteks } from "./dasar";
import { kelolaSdm, punyaPeran } from "./izin";
import { catatLog, kunci } from "./umum";
import { cryptBf, panjang, trimPg } from "./pengguna";
import { adminPosOutlet, simpanPinVault, simpanSandiPos } from "./pos-akses";
import { perangkatLangsung } from "./pos-checkout";
import { bacaRahasia } from "../rahasia";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const kiri = (v: string, nn: number) => [...v].slice(0, nn).join("");
const kosongNull = (v: string) => (v === "" ? null : v);
const PIN = /^[0-9]{4,6}$/;
/** Nilai DATETIME(6) baris MySQL dibandingkan dengan parameter timestamptz (is distinct from). */
const versiBeda = (kolom: unknown, p: string | null | undefined) => p == null || kolom == null || String(kolom) !== keUtcMikro(p);

/** text::boolean PostgreSQL */
function keBool(v: unknown): boolean | null {
  if (v == null) return null;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["t", "tr", "tru", "true", "y", "ye", "yes", "on", "1"].includes(s)) return true;
  if (["f", "fa", "fal", "fals", "false", "n", "no", "of", "off", "0"].includes(s)) return false;
  throw new GalatRpc(`invalid input syntax for type boolean: "${String(v)}"`);
}
/** text::int PostgreSQL */
function keInt(v: unknown): number | null {
  if (v == null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type integer: "${s}"`);
  return Number(s);
}
const teksJson = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));

// ---------------- alur shift & modal ----------------
/** atur_alur_shift_pos(p_outlet, p_aktif, p_pin, p_versi) → pos_kas_internal.atur_shift_pin */
export async function aturAlurShiftPos(k: Konteks, a: { p_outlet: string; p_aktif: boolean | null; p_pin: string | null; p_versi: number | null }) {
  const o = a.p_outlet, pin = a.p_pin ?? "";
  if (!(await adminPosOutlet(k, o))) throw new GalatRpc("Hanya admin outlet yang berwenang");
  await kunci(k, `pos-outlet:${o}`);
  await k.c.query("INSERT IGNORE INTO pos_kas_internal__aturan_shift (outlet_id, aktif, versi, diubah_at) VALUES (?, FALSE, 0, UTC_TIMESTAMP(6))", [o]);
  const atur = (await satu(k, "SELECT * FROM pos_kas_internal__aturan_shift WHERE outlet_id = ? FOR UPDATE", [o]))!;
  if (a.p_versi == null || Number(a.p_versi) !== Number(atur.versi)) throw new GalatRpc("Pengaturan sudah berubah. Muat ulang dahulu");
  if (pin !== "" && !PIN.test(pin)) throw new GalatRpc("PIN outlet harus 4–6 angka");
  if (a.p_aktif && atur.pin_hash == null && pin === "") throw new GalatRpc("Isi PIN outlet sebelum mengaktifkan alur shift");
  await ubah(k, "pos_kas_internal__aturan_shift", "outlet_id = ?", [o],
    { aktif: a.p_aktif, pin_hash: pin === "" ? atur.pin_hash : cryptBf(pin), versi: Number(atur.versi) + 1, diubah_at: new Date() }, "outlet_id");
  await catatLog(k, "atur_alur_shift_pos", "outlet", o, null, { aktif: a.p_aktif, pin_diubah: pin !== "" });
  if (pin !== "") await simpanPinVault(k, o, pin);
  return null;
}

/** atur_modal_pos(p_sesi, p_device, p_jumlah) → modal_shift_aman → modal_langsung */
export async function aturModalPos(k: Konteks, a: { p_sesi: string; p_device: string | null; p_jumlah: number | null }) {
  if (await satu(k, "SELECT 1 FROM pos_kas_internal__shift_baru WHERE sesi_id = ?", [a.p_sesi])) throw new GalatRpc("Modal awal sudah dicatat. Gunakan serah terima untuk pergantian petugas");
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [a.p_sesi]);
  if (!s || (await perangkatLangsung(k, s.outlet_id as string, a.p_device ?? undefined)) == null) throw new GalatRpc("Kas bukan milik outlet akun ini");
  const j = a.p_jumlah;
  if (s.ditutup_at != null || j == null || j < 0 || j > 1e12) throw new GalatRpc("Modal/kas tidak valid");
  await ubah(k, "sesi_kas", "id = ?", [a.p_sesi], { modal_laci: j });
  await catatLog(k, "atur_modal_pos", "sesi_kas", a.p_sesi, { modal: s.modal_laci == null ? null : Number(s.modal_laci) }, { modal: j });
  return null;
}

// ---------------- posisi jadwal ----------------
/** atur_posisi_jadwal(p_id, p_posisi) */
export async function aturPosisiJadwal(k: Konteks, a: { p_id: string; p_posisi: string | null }) {
  const j = await satu(k, "SELECT * FROM jadwal_shift WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!j) throw new GalatRpc("Jadwal tidak ditemukan. Muat ulang");
  if (!k.uid || !(await kelolaSdm(k, j.outlet_id as string))) throw new GalatRpc("Hanya Owner/HRD atau SPV outlet ini yang dapat mengatur posisi");
  const posisi = a.p_posisi == null ? null : kosongNull(trimPg(a.p_posisi));
  await ubah(k, "jadwal_shift", "id = ?", [a.p_id], { posisi });
  await catatLog(k, "atur_posisi_jadwal", "jadwal_shift", a.p_id, { posisi: j.posisi ?? null }, { posisi });
  return { ok: "Posisi disimpan." };
}

/** atur_posisi_outlet(p_outlet, p_posisi) */
export async function aturPosisiOutlet(k: Konteks, a: { p_outlet: string; p_posisi: unknown }) {
  if (!k.uid || !(await kelolaSdm(k, a.p_outlet))) throw new GalatRpc("Tidak berwenang untuk outlet ini");
  const p = a.p_posisi;
  if (p != null && (!Array.isArray(p) || p.length > 12)) throw new GalatRpc("Daftar posisi tidak valid (maks. 12)");
  const v: Json[] = [];
  for (const e of Array.isArray(p) ? p : []) {
    const nama = e !== null && typeof e === "object" && !Array.isArray(e) ? teksJson((e as Json).nama) : null;
    if (trimPg(nama) === "") continue;
    const min = keInt((e as Json).min);
    v.push({ nama: trimPg(nama), min: Math.max(0, Math.min(20, min ?? 0)) });
  }
  const lama = await satu(k, "SELECT posisi_jadwal FROM outlet WHERE id = ?", [a.p_outlet]);
  await ubah(k, "outlet", "id = ?", [a.p_outlet], { posisi_jadwal: v });
  const l = lama?.posisi_jadwal;
  await catatLog(k, "atur_posisi_outlet", "outlet", a.p_outlet, typeof l === "string" ? JSON.parse(l) : l ?? null, v);
  return { ok: "Daftar posisi disimpan." };
}

// ---------------- QRIS, struk, tampil dashboard ----------------
/** atur_qris_integrasi(...) → atur_qris + penyedia/merchant */
export async function aturQrisIntegrasi(k: Konteks, a: { p_outlet: string; p_url: string | null; p_payload: string | null; p_nama: string | null; p_dinamis: boolean | null; p_penyedia: string | null; p_merchant: string | null }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Tidak diizinkan");
  const payload = a.p_payload === "" ? null : a.p_payload;
  if (payload != null && !payload.startsWith("000201")) throw new GalatRpc("Isi QRIS tidak valid");
  const r = await ubah(k, "outlet", "id = ?", [a.p_outlet], {
    qris_url: a.p_url === "" ? null : a.p_url, qris_payload: payload, qris_nama: a.p_nama == null ? null : kosongNull(trimPg(a.p_nama)),
    qris_dinamis: false, qris_mode: a.p_dinamis ? "dinamis" : "statis",
  });
  if (!r.length) throw new GalatRpc("Outlet tidak ditemukan");
  await ubah(k, "outlet", "id = ?", [a.p_outlet], {
    qris_penyedia: a.p_penyedia == null ? null : kosongNull(kiri(trimPg(a.p_penyedia), 80)),
    qris_merchant_id: a.p_merchant == null ? null : kosongNull(kiri(trimPg(a.p_merchant), 120)),
  });
  return null;
}

/** atur_struk_outlet(p) → struk_internal.atur */
export async function aturStrukOutlet(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const o = teksJson(p.outlet_id);
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Hanya Owner / Admin Pusat / Admin Gudang yang boleh mengubah struk");
  if (o != null && !/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(o)) throw new GalatRpc(`invalid input syntax for type uuid: "${o}"`);
  if (o == null || !(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND deleted_at IS NULL", [o.toLowerCase()]))) throw new GalatRpc("Outlet tidak ditemukan");
  const t = (x: unknown) => trimPg(teksJson(x) ?? "");
  const judul = t(p.judul) || "RUMA";
  const logo = keBool(teksJson(p.tampil_logo)) ?? true;
  const nilai = [judul, t(p.alamat), t(p.telepon), t(p.instagram), t(p.wifi), t(p.tagline), t(p.hashtag), t(p.catatan), logo];
  await k.c.query(`INSERT INTO struk_outlet (outlet_id, judul, alamat, telepon, instagram, wifi, tagline, hashtag, catatan, tampil_logo, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6), ?) ON DUPLICATE KEY UPDATE judul = VALUES(judul), alamat = VALUES(alamat), telepon = VALUES(telepon),
    instagram = VALUES(instagram), wifi = VALUES(wifi), tagline = VALUES(tagline), hashtag = VALUES(hashtag), catatan = VALUES(catatan),
    tampil_logo = VALUES(tampil_logo), updated_at = UTC_TIMESTAMP(6), updated_by = VALUES(updated_by)`, [o.toLowerCase(), ...nilai, k.uid]);
  await catatLog(k, "atur_struk_outlet", "struk_outlet", null, null, p);
  return null;
}

/** atur_tampil_dashboard_pos(p_outlet, p_sebelum, p_tampil) */
export async function aturTampilDashboardPos(k: Konteks, a: { p_outlet: string; p_sebelum: boolean | null; p_tampil: boolean | null }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Tidak diizinkan");
  if (a.p_sebelum == null || a.p_tampil == null) throw new GalatRpc("Pilihan tidak valid");
  const r = await ubah(k, "outlet", "id = ? AND mode = 'asli' AND deleted_at IS NULL AND tampil_dashboard_pos = ?", [a.p_outlet, a.p_sebelum], { tampil_dashboard_pos: a.p_tampil });
  if (!r.length) throw new GalatRpc("Pengaturan sudah berubah atau outlet tidak tersedia. Muat ulang halaman.");
  return Boolean(Number(r[0].tampil_dashboard_pos));
}

/** atur_testing_pos / status_testing_pos: pengunci lama sudah dihapus di produksi. */
export async function aturTestingPos() { throw new GalatRpc("Pengunci/testing POS sudah dihapus. Gunakan POS langsung"); }
export async function statusTestingPos() { return false; }

// ---------------- akses & sandi akun outlet ----------------
/** Tarik izin online semua perangkat outlet (pos_izin.ditarik_at). */
async function tarikIzin(k: Konteks, o: string, kini: Date) {
  await k.c.query(`UPDATE matur_internal__pos_izin SET ditarik_at = COALESCE(ditarik_at, ?) WHERE perangkat_id IN (SELECT id FROM pos_perangkat WHERE outlet_id = ?)`, [kini, o]);
}

/** public.atur_akses_pos_outlet(p_outlet, p_username, p_password, p_aktif) */
async function aturAksesPosOutlet(k: Konteks, o: string, username: string | null, password: string | null, aktif: boolean | null) {
  const un = username == null ? null : trimPg(username).toLowerCase();
  if (!(await adminPosOutlet(k, o))) throw new GalatRpc("Tidak berwenang mengelola outlet ini");
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND deleted_at IS NULL", [o]))) throw new GalatRpc("Outlet tidak ditemukan");
  if (un != null && !/^[a-z0-9][a-z0-9._-]{2,49}$/.test(un)) throw new GalatRpc("Username 3–50 karakter: huruf kecil, angka, titik, garis bawah atau strip");
  await kunci(k, `pos-outlet:${o}`);
  const lama = await satu(k, "SELECT * FROM matur_internal__pos_outlet_akses WHERE outlet_id = ? FOR UPDATE", [o]);
  const pw = password ?? "";
  if ((!lama || lama.deleted_at != null || pw !== "") && (panjang(pw) < 10 || Buffer.byteLength(pw) > 72)) throw new GalatRpc("Password minimal 10 karakter");
  const kini = new Date();
  try {
    if (!lama) await sisip(k, "matur_internal__pos_outlet_akses", { outlet_id: o, username: un, password_hash: cryptBf(pw), aktif, admin_id: k.uid, diubah_at: kini }, { tanpaId: true });
    else await ubah(k, "matur_internal__pos_outlet_akses", "outlet_id = ?", [o],
      { username: un, password_hash: pw === "" ? lama.password_hash : cryptBf(pw), aktif, admin_id: k.uid, diubah_at: kini, deleted_at: null }, "outlet_id");
  } catch (e) {
    if ((e as { errno?: number }).errno === 1062) throw new GalatRpc("Username POS sudah dipakai outlet lain. Gunakan username berbeda");
    throw e;
  }
  if (pw !== "") await simpanSandiPos(k, o, pw);
  if (aktif === false || pw !== "") await tarikIzin(k, o, kini);
  await catatLog(k, "atur_akses_pos_outlet", "outlet", o, null, { username: un, aktif, password_diganti: pw !== "" });
}

/** simpan_akses_pos_outlet(p_outlet, p_username, p_password, p_aktif, p_baru, p_versi) */
export async function simpanAksesPosOutlet(k: Konteks, a: { p_outlet: string; p_username: string | null; p_password: string | null; p_aktif: boolean | null; p_baru: boolean | null; p_versi: string | null }) {
  const o = a.p_outlet;
  if (!(await adminPosOutlet(k, o))) throw new GalatRpc("Tidak berwenang mengelola outlet ini");
  if (a.p_baru == null) throw new GalatRpc("Pilih tambah atau edit akses");
  await kunci(k, `pos-outlet:${o}`);
  const ak = await satu(k, "SELECT * FROM matur_internal__pos_outlet_akses WHERE outlet_id = ? FOR UPDATE", [o]);
  if (a.p_baru) { if (ak && ak.deleted_at == null) throw new GalatRpc("Outlet sudah memiliki akses POS. Gunakan Edit"); }
  else {
    if (!ak || ak.deleted_at != null) throw new GalatRpc("Akses sudah dihapus atau belum dibuat. Muat ulang daftar");
    if (versiBeda(ak.diubah_at, a.p_versi)) throw new GalatRpc("Akses sudah berubah. Muat ulang daftar sebelum mengedit");
  }
  await aturAksesPosOutlet(k, o, a.p_username, a.p_password, a.p_aktif);
  await catatLog(k, a.p_baru ? "tambah_akses_pos_outlet" : "edit_akses_pos_outlet", "outlet", o, null,
    { username: a.p_username == null ? null : trimPg(a.p_username).toLowerCase(), aktif: a.p_aktif });
  return null;
}

/** hapus_akses_pos_outlet(p_outlet, p_versi) — kredensial dimatikan, riwayat & identitas perangkat dipertahankan. */
export async function hapusAksesPosOutlet(k: Konteks, a: { p_outlet: string; p_versi: string | null }) {
  const o = a.p_outlet;
  if (!(await adminPosOutlet(k, o))) throw new GalatRpc("Tidak berwenang mengelola outlet ini");
  await kunci(k, `pos-outlet:${o}`);
  const ak = await satu(k, "SELECT * FROM matur_internal__pos_outlet_akses WHERE outlet_id = ? FOR UPDATE", [o]);
  if (!ak || ak.deleted_at != null) throw new GalatRpc("Akses sudah dihapus atau belum dibuat. Muat ulang daftar");
  if (versiBeda(ak.diubah_at, a.p_versi)) throw new GalatRpc("Akses sudah berubah. Muat ulang daftar sebelum menghapus");
  const kini = new Date();
  await ubah(k, "matur_internal__pos_outlet_akses", "outlet_id = ?", [o], {
    aktif: false, deleted_at: kini, diubah_at: kini, admin_id: k.uid, username: `!deleted!${o.replace(/-/g, "")}`, password_hash: cryptBf(randomUUID()),
  }, "outlet_id");
  await tarikIzin(k, o, kini);
  await catatLog(k, "hapus_akses_pos_outlet", "outlet", o, { username: ak.username, aktif: Boolean(Number(ak.aktif)) }, { akses_dihapus: true, riwayat_dipertahankan: true });
  return null;
}

/** lihat_sandi_pos_outlet(p_outlet) */
export async function lihatSandiPosOutlet(k: Konteks, a: { p_outlet: string }) {
  if (!(await adminPosOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak berwenang melihat sandi outlet ini");
  const ak = await satu(k, "SELECT * FROM matur_internal__pos_outlet_akses WHERE outlet_id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_outlet]);
  if (!ak) throw new GalatRpc("Akses POS tidak ditemukan");
  if (ak.password_secret_id == null) return { belum_tersimpan: true };
  const sandi = await bacaRahasia(k.c, ak.password_secret_id as string);
  if (sandi == null) throw new GalatRpc("Sandi belum dapat ditampilkan");
  await catatLog(k, "lihat_sandi_pos_outlet", "outlet", a.p_outlet, null, null);
  return { sandi };
}

/** simpan_sandi_pos_lama(p_outlet, p_sandi, p_versi) — simpan sandi yang sudah benar agar bisa dilihat admin. */
export async function simpanSandiPosLama(k: Konteks, a: { p_outlet: string; p_sandi: string | null; p_versi: string | null }) {
  if (!(await adminPosOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak berwenang mengelola sandi outlet ini");
  const ak = await satu(k, "SELECT * FROM matur_internal__pos_outlet_akses WHERE outlet_id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_outlet]);
  if (!ak) throw new GalatRpc("Akses POS tidak ditemukan");
  if (versiBeda(ak.diubah_at, a.p_versi)) throw new GalatRpc("Akses sudah berubah. Muat ulang daftar");
  const g = await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_login_gagal WHERE username = ? AND at > UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE", [ak.username]);
  if (Number(g?.n) >= 8) return { error: "Terlalu banyak percobaan. Coba lagi 15 menit lagi." };
  const s = a.p_sandi ?? "";
  const { compareSync } = await import("bcryptjs");
  if (s === "" || Buffer.byteLength(s) > 72 || String(ak.password_hash).length !== 60 || !compareSync(s, String(ak.password_hash))) {
    await k.c.query("INSERT INTO matur_internal__pos_login_gagal (username) VALUES (?)", [ak.username]);
    return { error: "Sandi tidak cocok dengan password POS saat ini. Tidak ada perubahan." };
  }
  await simpanSandiPos(k, a.p_outlet, s);
  await catatLog(k, "simpan_sandi_pos_lama", "outlet", a.p_outlet, null, null);
  return { ok: true };
}
