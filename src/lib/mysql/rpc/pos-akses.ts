// M1: port RPC akses POS — login akun outlet, PIN alur shift, laporan perangkat, otorisasi PIN SPV.
// Definisi PostgreSQL = produksi (masuk_pos_outlet diambil dari produksi 31 Des 2026, lihat postgres-baseline/004).
// Vault → rahasia_app (AES-256-GCM); crypt/gen_salt('bf') → bcrypt $2a$.
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { catatLog, kunci, peranDiOutlet, sha256 } from "./umum";
import { geserStok, perangkatLangsung } from "./pos-checkout";
import { cryptBf, panjang, sisipAkun, trimPg } from "./pengguna";
import { bacaRahasia, buatRahasia, ubahRahasia } from "../rahasia";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
export const cocokBf = (x: string, h: unknown) => typeof h === "string" && h.length === 60 && bcrypt.compareSync(x, h);
const PIN = /^[0-9]{4,6}$/;

/** matur_internal.admin_pos_outlet(o) */
export async function adminPosOutlet(k: Konteks, o: string | null) {
  if (!k.uid) return false;
  return !!(await satu(k, `SELECT 1 FROM pengguna u JOIN penugasan t ON t.pengguna_id = u.id WHERE u.id = ? AND u.status = 'aktif'
    AND (t.peran IN ('owner','admin_pusat') OR (t.peran IN ('hrd','admin_gudang') AND (t.outlet_id IS NULL OR t.outlet_id = ?)))`, [k.uid, o]));
}

/** matur_internal.simpan_sandi_pos(o, sandi) */
export async function simpanSandiPos(k: Konteks, o: string, sandi: string) {
  const r = await satu(k, "SELECT password_secret_id FROM matur_internal__pos_outlet_akses WHERE outlet_id = ? FOR UPDATE", [o]);
  const sid = r?.password_secret_id as string | null | undefined;
  if (sid == null) {
    const baru = await buatRahasia(k.c, sandi);
    await ubah(k, "matur_internal__pos_outlet_akses", "outlet_id = ?", [o], { password_secret_id: baru }, "outlet_id");
  } else await ubahRahasia(k.c, sid, sandi);
}

/** masuk_pos_outlet(p_username, p_sandi, p_rahasia, p_password) — login tablet dengan akun outlet (tamu). */
export async function masukPosOutlet(k: Konteks, a: { p_username: string | null; p_sandi: string | null; p_rahasia: string | null; p_password: string | null }) {
  if (panjang(a.p_rahasia) < 40 || panjang(a.p_password) < 24) return { error: "Identitas perangkat tidak valid" };
  const nmGagal = trimPg(a.p_username).toLowerCase();
  const gagal = await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_login_gagal WHERE at > UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE AND username = ?", [nmGagal]);
  if (Number(gagal?.n) >= 8) return { error: "Terlalu banyak percobaan. Coba lagi 15 menit lagi." };
  const cred = a.p_username == null ? undefined
    : await satu(k, "SELECT * FROM matur_internal__pos_outlet_akses WHERE username = ? AND aktif AND deleted_at IS NULL FOR UPDATE", [nmGagal]);
  const sandi = a.p_sandi ?? "";
  if (!cred?.outlet_id || sandi === "" || Buffer.byteLength(sandi) > 72 || !cocokBf(sandi, cred.password_hash)) {
    await k.c.query("INSERT INTO matur_internal__pos_login_gagal (username) VALUES (?)", [[...nmGagal].slice(0, 100).join("")]);
    return { error: "Username atau password outlet salah, atau akses belum aktif." };
  }
  const o = cred.outlet_id as string, admin = cred.admin_id as string | null;
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND deleted_at IS NULL", [o]))) return { error: "Outlet tidak aktif" };
  const namaOutlet = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [o]))!.nama as string;
  const hashDev = sha256(a.p_rahasia ?? "");
  let dev: Record<string, unknown> | undefined = await satu(k, "SELECT d.* FROM pos_perangkat d JOIN matur_internal__pos_perangkat_rahasia r ON r.perangkat_id = d.id WHERE r.hash = ?", [hashDev]);
  if (dev && dev.status === "dicabut") return { error: "Tablet ini dicabut aksesnya oleh admin. Hubungi HRD/Admin Gudang." };
  const kini = new Date();
  let akun: string;
  if (dev && dev.akun_id != null) {
    akun = dev.akun_id as string;
    if (dev.outlet_id !== o) {
      await ubah(k, "pos_perangkat", "id = ?", [dev.id], { outlet_id: o, diubah_at: kini });
      await ubah(k, "penugasan", "pengguna_id = ? AND peran = 'tablet'", [akun], { outlet_id: o });
    }
    await ubah(k, "pos_perangkat", "id = ?", [dev.id], { status: "aktif", diubah_at: kini });
    await ubah(k, "pengguna", "id = ?", [akun], { status: "aktif" });
  } else {
    akun = randomUUID();
    const email = `tablet-${akun.replace(/-/g, "").slice(0, 12)}@tablet.matur.id`;
    await sisipAkun(k, akun, email, String(a.p_password), `Tablet ${namaOutlet}`);
    await sisip(k, "pengguna", { id: akun, nama: `Tablet ${namaOutlet}`, email, status: "aktif", akun_tablet: true });
    await sisip(k, "penugasan", { pengguna_id: akun, peran: "tablet", outlet_id: o });
    if (!dev) {
      dev = await sisip(k, "pos_perangkat", { outlet_id: o, nama: `Tablet ${namaOutlet}`, status: "aktif", diminta_oleh: admin, disetujui_oleh: admin, mode: "kasir", akun_id: akun });
      await k.c.query("INSERT INTO matur_internal__pos_perangkat_rahasia (perangkat_id, hash) VALUES (?, ?)", [dev!.id, hashDev]);
    } else await ubah(k, "pos_perangkat", "id = ?", [dev.id], { outlet_id: o, akun_id: akun, status: "aktif", diubah_at: kini });
  }
  const email = (await satu(k, "SELECT email FROM pengguna WHERE id = ?", [akun]))?.email ?? null;
  await ubah(k, "pos_perangkat", "id = ?", [dev!.id], { login_at: kini, login_pengguna_id: null, kredensial_at: cred.diubah_at });
  await k.c.query("UPDATE akun SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [cryptBf(String(a.p_password)), akun]);
  await catatLog({ ...k, uid: akun }, "masuk_pos_outlet", "pos_perangkat", String(dev!.id), null, { outlet: namaOutlet });
  if (cred.password_secret_id == null) await simpanSandiPos(k, o, sandi);
  return { email, outlet_id: o, outlet: namaOutlet, nama: namaOutlet };
}

/** lapor_perangkat_pos(p_rahasia, p_ids, p_beku, p_info) — detak tablet + jumlah antrean offline. */
export async function laporPerangkatPos(k: Konteks, a: { p_rahasia: string | null; p_ids: string[] | null; p_beku?: boolean | null; p_info: string | null }) {
  const kandidat = k.uid ? await q(k, "SELECT id, outlet_id FROM pos_perangkat WHERE akun_id = ?", [k.uid]) : [];
  let dev: string | null = null;
  for (const d of kandidat) if ((await perangkatLangsung(k, d.outlet_id as string, a.p_rahasia ?? undefined)) === d.id) { dev = d.id as string; break; }
  if (!dev) throw new GalatRpc("Akun/perangkat tidak sesuai");
  if (a.p_ids == null || a.p_ids.length > 1000) throw new GalatRpc("Antrean tidak valid");
  const info = a.p_info == null ? null : [...a.p_info].slice(0, 300).join("");
  await k.c.query("UPDATE pos_perangkat SET terlihat_at = UTC_TIMESTAMP(6), antrean_jumlah = ?, antrean_at = UTC_TIMESTAMP(6), info_perangkat = ? WHERE id = ?", [a.p_ids.length, info, dev]);
  return { beku: false, pindah_id: null };
}

// ---------------- PIN alur shift (pos_kas_internal) ----------------
/** pos_kas_internal.verifier_pin(o, d, pin): null = cocok, teks = alasan gagal. */
async function verifierPin(k: Konteks, o: string, d: string | null, pin: string): Promise<string | null> {
  const dev = await perangkatLangsung(k, o, d ?? undefined);
  if (!dev) throw new GalatRpc("Akun perangkat tidak sesuai");
  const atur = await satu(k, "SELECT * FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o]);
  await k.c.query("INSERT IGNORE INTO pos_kas_internal__pin_percobaan (perangkat_id, jumlah, sejak) VALUES (?, 0, UTC_TIMESTAMP(6))", [dev]);
  const p = (await satu(k, "SELECT jumlah, sejak < UTC_TIMESTAMP(6) - INTERVAL 1 MINUTE lama FROM pos_kas_internal__pin_percobaan WHERE perangkat_id = ? FOR UPDATE", [dev]))!;
  let jumlah = Number(p.jumlah);
  if (Number(p.lama) === 1) { await k.c.query("UPDATE pos_kas_internal__pin_percobaan SET jumlah = 0, sejak = UTC_TIMESTAMP(6) WHERE perangkat_id = ?", [dev]); jumlah = 0; }
  if (jumlah >= 8) return "Terlalu banyak percobaan PIN. Tunggu satu menit lalu coba lagi";
  if (atur?.pin_hash == null || !cocokBf(pin, atur.pin_hash)) {
    await k.c.query("UPDATE pos_kas_internal__pin_percobaan SET jumlah = jumlah + 1 WHERE perangkat_id = ?", [dev]);
    return "PIN outlet tidak sesuai";
  }
  await k.c.query("UPDATE pos_kas_internal__pin_percobaan SET jumlah = 0 WHERE perangkat_id = ?", [dev]);
  return null;
}

/** cek_pin_alur_shift(p_outlet, p_device, p_pin) */
export async function cekPinAlurShift(k: Konteks, a: { p_outlet: string; p_device: string | null; p_pin: string | null }) {
  if (!PIN.test(a.p_pin ?? "")) return { error: "PIN outlet terdiri dari 4–6 angka" };
  const e = await verifierPin(k, a.p_outlet, a.p_device, a.p_pin!);
  return e != null ? { error: e } : { ok: true };
}

/** lihat_pin_alur_shift(p_outlet) */
export async function lihatPinAlurShift(k: Konteks, a: { p_outlet: string }) {
  if (!(await adminPosOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak berwenang melihat PIN outlet ini");
  const atur = await satu(k, "SELECT * FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [a.p_outlet]);
  if (!atur?.outlet_id || atur.pin_hash == null) return { belum_diatur: true };
  if (atur.pin_secret_id == null) return { belum_tersimpan: true };
  const pin = await bacaRahasia(k.c, atur.pin_secret_id as string);
  if (pin == null) return { belum_tersimpan: true };
  await catatLog(k, "lihat_pin_alur_shift", "outlet", a.p_outlet, null, null);
  return { pin };
}

/** pos_kas_internal.simpan_pin_vault(o, pin) */
export async function simpanPinVault(k: Konteks, o: string, pin: string | null) {
  const atur = await satu(k, "SELECT * FROM pos_kas_internal__aturan_shift WHERE outlet_id = ? FOR UPDATE", [o]);
  if (!atur?.outlet_id || atur.pin_hash == null || !pin || !PIN.test(pin) || !cocokBf(pin, atur.pin_hash)) return false;
  if (atur.pin_secret_id == null) {
    const sid = await buatRahasia(k.c, pin);
    await ubah(k, "pos_kas_internal__aturan_shift", "outlet_id = ?", [o], { pin_secret_id: sid }, "outlet_id");
  } else await ubahRahasia(k.c, atur.pin_secret_id as string, pin);
  return true;
}

/** simpan_pin_alur_shift_lama(p_outlet, p_pin) — simpan PIN lama (yang sudah benar) agar bisa dilihat admin. */
export async function simpanPinAlurShiftLama(k: Konteks, a: { p_outlet: string; p_pin: string | null }) {
  const o = a.p_outlet;
  if (!(await adminPosOutlet(k, o))) throw new GalatRpc("Tidak berwenang mengelola PIN outlet ini");
  await kunci(k, `pos-outlet:${o}`);
  const n = await satu(k, "SELECT COUNT(*) n FROM log_aktivitas WHERE aksi = 'pin_alur_shift_salah' AND entitas_id = ? AND waktu > UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE", [o]);
  if (Number(n?.n) >= 8) return { error: "Terlalu banyak percobaan. Coba lagi 15 menit lagi." };
  if (!(await simpanPinVault(k, o, a.p_pin))) {
    await catatLog(k, "pin_alur_shift_salah", "outlet", o, null, null);
    return { error: "PIN tidak cocok dengan PIN outlet saat ini. Tidak ada perubahan." };
  }
  await catatLog(k, "simpan_pin_alur_shift_lama", "outlet", o, null, null);
  return { ok: true };
}

/** mulai_shift_pin / tutup_shift_pin: jalur lama yang sudah dimatikan di produksi (selalu galat). */
export async function mulaiShiftPin() { throw new GalatRpc("Gunakan Buka POS tim"); }
export async function tutupShiftPin() { throw new GalatRpc("Gunakan penutupan kas tim pada tablet yang disetujui"); }

// ---------------- otorisasi PIN SPV ----------------
/** matur_internal.perangkat(o, rahasia) */
export async function perangkatTim(k: Konteks, o: string, rahasia: string | null) {
  if (!k.uid || rahasia == null) return null;
  const d = await satu(k, `SELECT d.id FROM pos_perangkat d JOIN matur_internal__pos_perangkat_rahasia r ON r.perangkat_id = d.id
    WHERE d.outlet_id = ? AND d.status = 'aktif' AND r.hash = ?`, [o, sha256(rahasia)]);
  if (!d || !(await peranDiOutlet(k, o, ["kasir", "barista", "spv"]))) return null;
  return d.id as string;
}

/** matur_internal.cek_pin_tim(uid, pin, perangkat) */
export async function cekPinTim(k: Konteks, u: string | null, pin: string | null, dev: string) {
  if (!k.uid) return false;
  const g = await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pin_gagal WHERE (pengguna_id = ? OR perangkat_id = ?) AND at > UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE", [u, dev]);
  if (Number(g?.n) >= 5) return false;
  const h = u == null ? undefined : (await satu(k, "SELECT pin_hash FROM matur_internal__pos_pin WHERE pengguna_id = ?", [u]))?.pin_hash;
  const valid = h != null && PIN.test(pin ?? "") && cocokBf(pin!, h);
  if (!valid) await k.c.query("INSERT INTO matur_internal__pos_pin_gagal (pengguna_id, perangkat_id) VALUES (?, ?)", [u, dev]);
  return valid;
}

/** otorisasi_pin_pos(p_outlet, p_device, p_kode, p_pin, p_aksi, p_nilai, p_transaksi, p_alasan) */
export async function otorisasiPinPos(k: Konteks, a: { p_outlet: string; p_device: string | null; p_kode: string | null; p_pin: string | null; p_aksi: string | null; p_nilai: number | null; p_transaksi: string | null; p_alasan: string | null }) {
  const dev = await perangkatTim(k, a.p_outlet, a.p_device);
  if (!dev) throw new GalatRpc("Gunakan tablet outlet yang disetujui");
  const p = a.p_kode == null ? undefined : await satu(k, `SELECT p.pengguna_id, u.nama FROM matur_internal__pos_pin p JOIN pengguna u ON u.id = p.pengguna_id AND u.status = 'aktif'
    WHERE p.kode = ?`, [trimPg(a.p_kode).toLowerCase()]);
  const uid = (p?.pengguna_id as string) ?? null, nm = (p?.nama as string) ?? null;
  if (!(await cekPinTim(k, uid, a.p_pin, dev))) return { error: "Kode/PIN salah atau dibatasi 15 menit" };
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ? AND peran = 'spv'", [uid, a.p_outlet]))) throw new GalatRpc("Hanya PIN SPV outlet ini");
  if (a.p_aksi === "diskon") {
    if (a.p_nilai == null || a.p_nilai < 0 || a.p_nilai > 100) throw new GalatRpc("Persen tidak valid");
    const r = await sisip(k, "otorisasi", { outlet_id: a.p_outlet, jenis: "diskon", nilai: a.p_nilai, oleh: uid });
    return { otorisasi: r.id, nama: nm };
  }
  if (a.p_aksi === "void") {
    if (panjang(trimPg(a.p_alasan)) < 3) throw new GalatRpc("Alasan void wajib");
    const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? AND outlet_id = ? AND status = 'lunas' FOR UPDATE", [a.p_transaksi, a.p_outlet]);
    if (!t || !(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND ditutup_at IS NULL", [t.sesi_kas_id]))) throw new GalatRpc("Transaksi tidak tersedia atau sesi ditutup");
    await ubah(k, "transaksi", "id = ?", [t.id], { status: "void", void_oleh: uid, void_alasan: a.p_alasan, void_at: new Date() });
    const rs = await q(k, "SELECT bahan_id, CAST(SUM(jumlah) AS CHAR) jml FROM mutasi_stok WHERE ref_id = ? AND jenis = 'pemakaian' GROUP BY bahan_id", [t.id]);
    for (const r of rs) {
      const j = String(r.jml);
      await geserStok(k, t.mode as string, t.outlet_id as string, r.bahan_id as string, j.startsWith("-") ? j.slice(1) : `-${j}`, "void", t.id as string, `Void oleh SPV ${nm}`);
    }
    await catatLog({ ...k, uid }, "void_pos", "transaksi", String(t.id), null, { alasan: a.p_alasan });
    return { ok: "Transaksi dibatalkan, stok dikembalikan" };
  }
  throw new GalatRpc("Tindakan tidak valid");
}
void (null as unknown as Json);
