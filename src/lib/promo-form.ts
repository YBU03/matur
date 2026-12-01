import type { AturanPromo, Promo } from "./promo";
import type { MenuPromo } from "./promo-menu";
/** Explicit IDs preserve the existing, frozen promo scope. New menus require selecting again. */
export function semuaMenuVoucher(menus: MenuPromo[]): AturanPromo[] {
  return [...new Set(menus.map((m) => m.id))].map((menu_id) => ({
    menu_id,
    varian_ids: [],
    jenis: "persen",
    nilai: 100,
  }));
}
export function validasiFormPromo(p: Promo): string {
  if (!p.nama.trim()) return "Isi nama promo terlebih dahulu.";
  if (!p.mulai || !p.selesai || p.selesai < p.mulai)
    return "Periksa tanggal mulai dan tanggal selesai promo.";
  if (!p.semua_outlet && !p.outlet_ids.length)
    return "Pilih minimal satu outlet pada bagian Outlet.";
  if (!p.aturan.length || p.aturan.some((a) => !a.menu_id))
    return "Belum ada menu dipilih. Klik “Gunakan semua menu & varian” atau pilih menu satu per satu.";
  if (p.aturan.length > 200)
    return "Maksimal 200 menu per promo. Pilih menu yang akan disertakan.";
  if (new Set(p.aturan.map((a) => a.menu_id)).size !== p.aturan.length)
    return "Ada menu yang dipilih dua kali. Hapus pilihan duplikat.";
  if (
    p.cakupan === "transaksi" &&
    (!Number.isSafeInteger(p.nilai_voucher) || Number(p.nilai_voucher) <= 0)
  )
    return "Isi nominal voucher dengan rupiah bulat lebih dari 0.";
  if (
    !Number.isSafeInteger(p.minimum_belanja ?? 0) ||
    Number(p.minimum_belanja ?? 0) < 0
  )
    return "Minimum belanja harus rupiah bulat, minimal 0.";
  if (
    p.batas_diskon != null &&
    (!Number.isSafeInteger(p.batas_diskon) || p.batas_diskon <= 0)
  )
    return "Batas maksimal diskon harus rupiah bulat lebih dari 0, atau kosongkan.";
  if (p.kuota != null && (!Number.isSafeInteger(p.kuota) || p.kuota <= 0))
    return "Kuota harus bilangan bulat lebih dari 0, atau kosongkan untuk tanpa batas.";
  return "";
}
