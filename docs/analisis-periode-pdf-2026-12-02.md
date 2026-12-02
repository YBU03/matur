# Analisis periode dan PDF visual — 2 Desember 2026

## Perubahan
- Data Penjualan dan Perbandingan menyimpan filter, hasil diterapkan, posisi halaman, serta pilihan rincian secara terpisah selama halaman terbuka.
- Pilihan bulan dan tahun berupa dropdown; tanggal kustom tetap tersedia. Pilihan bulan mengisi satu bulan kalender penuh, sehingga evaluasi bulan berjalan dapat dipersempit melalui tanggal Sampai.
- Perbandingan antarperiode atau sebelum–sesudah campaign. Nama campaign merupakan keterangan manual, bukan pemilihan/penentuan tanggal otomatis. Mode campaign membandingkan seluruh transaksi, memaksa filter promo kosong, dan menolak periode yang bertumpang tindih. Hari/jam/kanal/outlet sama untuk A dan B. Petunjuk perbandingan dan rata-rata per hari dipertahankan.
- Rincian 25 baris per halaman; data RPC tetap bertahap 500 dengan sidik konsistensi. Periode A/B dapat dipilih untuk rincian. Pergantian halaman tidak mengubah grafik/agregat.
- PDF: halaman perbandingan visual terlebih dahulu bila dua periode, lalu KPI/tren/kontribusi promo per periode, ringkasan angka dan tabel perbandingan, terakhir seluruh rincian transaksi dengan header berulang dan nomor halaman.
- Excel memakai nama sheet aman dan keterangan periode lengkap di dalam sheet. PDF/Excel dibuat di browser saat diminta, tanpa menyimpan berkas ke server.

## Batas dan perlindungan
Tidak mengubah database, RPC, jurnal, transaksi, penghitungan diskon, akses peran, polling, atau checkout. Ekspor tetap membaca semua halaman dan menolak sidik berubah/duplikat/data tidak lengkap. Grafik memakai agregat seluruh filter, bukan 25 baris yang tampil. Perubahan sebelum–sesudah tidak menyimpulkan sebab akibat tunggal campaign. Impor tanpa jam tetap dikecualikan ketika memilih jam tertentu dan diberi keterangan.

## Verifikasi
Browser fixture terisolasi 513 transaksi: navigasi 21 halaman sampai 13 baris terakhir; unduh Excel dari halaman terakhir; filter tab independen; dropdown bulan; campaign November/Desember; rincian periode B; PDF lengkap 27 halaman; layar 1440/800/390 tanpa overflow/error JS. PDF halaman awal dirender dan diperiksa. Fixture dan pengecualian middleware dilepas sebelum build. Lint terarah lolos.
