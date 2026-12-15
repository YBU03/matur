# Laporan sinkron Catatan Harian + pengaman + Mode Spreadsheet (15 Des 2026)

Sifat: **upgrade & pelengkap**. Tidak ada data yang dihapus/ditimpa/digeser, tidak ada migrasi database.
Laporan terbit (Kominot Oktober, UHB November) tidak berubah.

## A. Laporan = Catatan Harian
- `/laporan/proyeksi`: pendapatan per kolom (tunai, non tunai, GoFood, Grab, Shopee, TikTok, Ruma App, tumbler)
  dan Discount = **TOTAL Catatan Harian** (`rekap_harian` + `penjualan_manual`, `ringkasCatatanHarian`).
  Sebelumnya dasar angkanya `proyeksi_laporan` (per kanal, sebelum diskon) sehingga per kolom tidak sama dengan
  Catatan Harian sejak aturan per-metode 5 Nov (total bersih tetap sama).
- Rumus lama `proyeksi_laporan` **tetap dihitung** sebagai pembanding (kolom "Rumus lama" di perbandingan).
  Pembelian, opname, beban, rekap harian pembelian/biaya tetap dari `proyeksi_laporan`.
- Baris Discount dan "Koreksi lain (discount dikembalikan)" tetap ada; nilainya mengikuti kolom Discount Catatan Harian.
- Draft tersimpan tidak diubah otomatis; panel menandai beda dan menyediakan "Ambil ulang dari Catatan Harian".

## B/E. Pemeriksaan sebelum terbit (`src/lib/laporan-periksa.ts`)
- Daftar periksa: sinkron Catatan Harian, persediaan awal terisi, HPP tidak minus, laba kotor ≤ penjualan, kas tanpa selisih.
- **Memblokir terbit** (layar + server `setujuiMitra`): persediaan awal Rp0, HPP minus / laba kotor > penjualan,
  dan pendapatan draft *otomatis* ≠ Catatan Harian. Draft impor/manual: beda sinkron hanya peringatan.
- Peringatan (tidak memblokir): pembelian Rp0, HPP >85% / <5%, satu beban (selain gaji) >30% penjualan, selisih kas.
- Panel `pemeriksaan-laporan.tsx`: pesan bahasa sehari-hari + "Perbaiki di sini" (lompat & sorot kotak isian),
  rumus ala Excel lengkap dengan angka (sel bermasalah merah), perbandingan per kolom Laporan/Catatan Harian/Rumus lama,
  peringatan bila versi terbit berbeda dengan Catatan Harian terkini (versi terbit tidak diubah).

## C. Catatan Harian
- **Mode Spreadsheet** (Jspreadsheet CE 5.0.4, MIT; dimuat hanya saat dipilih; layar ≥768px; HP tetap tabel lama).
  Pilihan disimpan per perangkat (`localStorage`). Tabel lama tetap ada (tombol "Tabel biasa").
- Sel POS/pengeluaran/kas terkunci (abu-abu); hanya kolom penjualan bisa diubah. Perubahan ditampung (kuning),
  Ctrl+Z/Ctrl+Y, blok sel → jumlah & rata-rata, rumus sederhana `=15000+3500` (`src/lib/rumus-sel.ts`, tanpa eval)
  disimpan sebagai angka. "Simpan semua" → konfirmasi → `simpanKoreksi` (delta + keterangan; angka POS utuh, riwayat ada).
  Klik dua kali sel terkunci = buka rincian/pengeluaran.
- **Ekspor Excel dua sheet** (`src/lib/ekspor-laporan-harian.ts`): "Catatan Harian" (TOTAL = `SUM`) dan
  "Ringkasan Laporan" yang rumusnya merujuk TOTAL sheet 1; persediaan/pembelian/titipan/sedekah%/beban di luar
  Catatan Harian = sel kuning (terisi dari draft laporan bila ada) + baris CEK otomatis.

Jangan kembali memakai `proyeksi_laporan.pendapatan` sebagai angka laporan, dan jangan melonggarkan blokir terbit tanpa diskusi.
