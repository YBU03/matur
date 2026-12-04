# Loading Akunting & rekap harian cepat (4 Desember 2026)

## Masalah
- Periksa Internal / Preview Internal / laporan resmi kadang "nggak bisa": query `rekap_harian` (dipakai editor laporan dan Catatan Harian) memakan ±5 detik untuk akun Finance (Kominot November) dan sesekali lewat batas `statement_timeout` 8 detik peran `authenticated`. Log Postgres 4 Des mencatat banyak "canceling statement due to statement timeout".
- Tombol yang menarik data tidak memberi tanda memuat, sehingga terlihat gagal.
- `/laporan/[id]` menampilkan 404 saat query gagal sesaat; editor laporan diam-diam memakai angka harian kosong bila `rekap_harian` gagal.

## Perubahan
- Migrasi `20261204233906_rekap_harian_cepat.sql`: `rekap_harian` menjadi plpgsql SECURITY DEFINER dengan pemeriksaan `auth.uid()` + `boleh_outlet(p_outlet)` sekali di awal (setara RLS transaksi/sesi_kas/pembayaran), `tanggal_sesi` dihitung sekali per shift, indeks `pembayaran(transaksi_id)`. Rumus/kolom keluaran identik: dibandingkan 16 kombinasi outlet×bulan (Sep–Des) sebagai Finance, semua sama. Kominot Nov 4,8 s → 0,46 s; UHB Nov 0,95 s → 0,15 s. Outlet tanpa hak kini error "Tidak diizinkan" (sebelumnya hasil kosong).
- `src/components/memuat.tsx`: `Spinner`, `Link` pengganti `next/link` dengan spinner (`useLinkStatus`), `PenandaMemuat` + `usePindah` untuk filter outlet/bulan/tanggal, `HalamanMemuat` (loading.tsx) dan `GagalMemuat` (error.tsx, tombol Coba lagi).
- `loading.tsx` + `error.tsx` di rute Akunting: laporan, laporan-pos, catatan-harian, koreksi-penjualan, hpp-menu, persediaan, rumus-hpp, titipan, skema-bagi-hasil, tutup-buku, transfer, analisis-penjualan, subsidi-promo, meeting-laporan, penggajian, simulasi, portal/bep, stok-realtime.
- Tombol Simpan/Excel/PDF/Setujui/Hapus draft yang sudah punya status sibuk kini menampilkan spinner.
- Halaman laporan resmi, Preview Internal, editor laporan dan Catatan Harian melempar error (tampil "Data lambat dimuat · Coba lagi") bila sumber data gagal, bukan 404 atau angka parsial.

Tidak mengubah angka laporan, persetujuan/terbit, data resmi, POS, maupun refresh otomatis form akunting.
