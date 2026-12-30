// Mode Hemat (21 Des 2026): saat layar tidak dipakai, pemeriksaan berkala ke server berhenti agar CPU/kuota hemat.
// Hanya status di browser; tidak mengunci login, tidak mengubah data. Bangun = disentuh / tab dibuka lagi.

export type SetelanHemat = { aktif: boolean; menit: number; tenang_mulai: number; tenang_selesai: number; /** menit tidur sebelum keluar otomatis (halaman admin); 0 = mati */ keluar_menit: number };
export const SETELAN_HEMAT_AWAL: SetelanHemat = { aktif: true, menit: 10, tenang_mulai: 2, tenang_selesai: 6, keluar_menit: 5 };

/** Halaman yang TIDAK pernah keluar otomatis: POS, kasir/tablet, antrean, layar pemantau, Ruang Karyawan, halaman login. */
export function bebasKeluar(path: string) {
  return /^\/(kasir|pos|pos-offline|dashboard-pos|pantau-pos|karyawan|login|masuk|daftar|menunggu|pilih-peran|simulasi-qris)(\/|$)/.test(path) || path === "/";
}

let tidur = false;
const sibuk = new Set<string>();
const pendengar = new Set<(tidur: boolean) => void>();

/** true bila sedang mode hemat atau tab tidak terlihat → jangan memanggil server. */
export function sedangTidur(): boolean {
  if (tidur) return true;
  return typeof document !== "undefined" && document.visibilityState !== "visible";
}
export function statusTidur() {
  return tidur;
}
export function aturTidur(v: boolean) {
  if (v && sibuk.size) return;
  if (v === tidur) return;
  tidur = v;
  pendengar.forEach((f) => f(v));
}
/** Daftarkan pendengar; kembalikan fungsi berhenti. */
export function dengarHemat(f: (tidur: boolean) => void) {
  pendengar.add(f);
  return () => {
    pendengar.delete(f);
  };
}
/** Panggil f sekali setiap kali layar bangun dari mode hemat. */
export function saatBangun(f: () => void) {
  return dengarHemat((t) => {
    if (!t) f();
  });
}
/** Tahan mode hemat (mis. keranjang POS berisi / transaksi berjalan). */
export function tandaiSibuk(kunci: string, ya: boolean) {
  if (ya) {
    sibuk.add(kunci);
    if (tidur) aturTidur(false);
  } else sibuk.delete(kunci);
}
export function adaSibuk() {
  return sibuk.size > 0;
}

/** Jam WIB (0–23) saat ini. */
export function jamWib(now = new Date()) {
  return (now.getUTCHours() + 7) % 24;
}
/** Apakah jam sekarang termasuk jam tenang [mulai, selesai). Mendukung rentang lewat tengah malam. */
export function jamTenang(s: SetelanHemat, now = new Date()) {
  const j = jamWib(now);
  if (s.tenang_mulai === s.tenang_selesai) return false;
  return s.tenang_mulai < s.tenang_selesai ? j >= s.tenang_mulai && j < s.tenang_selesai : j >= s.tenang_mulai || j < s.tenang_selesai;
}
/** Batas diam (ms) sebelum tidur: jam tenang = 1 menit, selain itu sesuai setelan. */
export function batasDiam(s: SetelanHemat, now = new Date()) {
  return (jamTenang(s, now) ? 1 : Math.min(Math.max(s.menit, 2), 120)) * 60_000;
}
