# Laporan November UHB & perbaikan rumus tampilan — 15 Des 2026

## Data
Laporan resmi **Ruma Kopi UHB November 2026** (id `63915e1a-f2eb-480a-9f2d-5dd18e3c19ac`) diterbitkan atas instruksi pemilik
dari Excel "Laporan_Keuangan_Ruma_UHB_November_2026.xlsx" (data benar). Jalur: RPC `simpan_laporan_internal` (sumber `impor`,
buka sekarang) → `setujui_laporan_mitra`, sebagai akun Admin; dry-run ROLLBACK dulu. Tanpa arsip `sumber_excel`.
Angka: total penjualan 21.720.600, HPP 10.029.487, laba kotor 11.691.113, sedekah 292.277,825, beban 9.533.530,
laba bersih 1.865.305,175, Pengelola 45% / Mitra 55%, transfer 2.294.334. Mitra UHB dapat melihat; outlet lain tidak.

## Bug rumus (diperbaiki)
`hitung()` (`src/lib/laporan.ts`) membaca total dari arsip Excel memakai alamat sel tetap (H84, H83, G93, E118) sesuai
tata letak Oktober. Format November punya baris Tumbler sehingga baris bergeser: laba bersih dan total beban tertukar dan
total transfer terbaca 100.000. Kini dicari menurut **label baris** (kolom A–D) lalu kolom angkanya. Laporan Kominot Oktober
(satu-satunya yang punya arsip) terverifikasi terbaca di sel yang sama → angka tidak berubah.

## Temuan Proyeksi (belum diubah, perlu "gas" terpisah)
Proyeksi dari POS untuk outlet bulan pertama: persediaan awal otomatis Rp0 dan pembelian snack/dessert tidak ikut,
sehingga HPP minus dan laba kotor > penjualan. Usulan: persediaan awal wajib bulan pertama, peringatan HPP minus,
dan tagihan titipan ikut pembelian.
