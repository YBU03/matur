// Daftar fitur baru untuk indikator "Baru" di menu samping + panel "🔔 Yang baru".
// Sementara (temporary): tanda baca disimpan per perangkat/pengguna di localStorage; tambah butir baru di atas.
export type FiturBaru = { id: string; href: string; judul: string; ket: string; tanggal: string };

export const FITUR_BARU: FiturBaru[] = [
  { id: "2026-12-30-menu-jam", href: "/analisis-penjualan", judul: "Analisis Menu & Jam Ramai", ket: "Qty per menu, rekap menu per hari (mis. KSK/seasonal), jam ramai + grafik, unduh PDF/Excel.", tanggal: "2026-12-30" },
  { id: "2026-12-30-catatan-rinci", href: "/catatan-harian", judul: "Catatan Harian format akunting", ket: "Tab Tabel kini Rinci: satu pengeluaran satu baris, subtotal per hari; Excel sheet Transaksi + Laporan Keuangan.", tanggal: "2026-12-30" },
  { id: "2026-12-30-stok-susulan", href: "/stok/outlet", judul: "Stok Outlet: cek penjualan belum potong stok", ket: "Panel penjualan yang belum memotong stok (potong susulan) dan Rekap stok awal → akhir untuk SO, PDF/Excel.", tanggal: "2026-12-30" },
];

const KUNCI = "matoer.yang-baru.dibaca";
export function sudahDibaca(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KUNCI) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
export function tandaiDibaca(ids: string[]) {
  try {
    const s = sudahDibaca();
    ids.forEach((i) => s.add(i));
    localStorage.setItem(KUNCI, JSON.stringify([...s].slice(-100)));
    window.dispatchEvent(new Event("matoer:yang-baru"));
  } catch {
    /* penyimpanan tidak tersedia */
  }
}
/** fitur baru yang relevan untuk menu peran ini (href ada di menu) dan belum dibaca */
export function belumDibaca(hrefMenu: string[], dibaca: Set<string>) {
  return FITUR_BARU.filter((f) => hrefMenu.includes(f.href) && !dibaca.has(f.id));
}
