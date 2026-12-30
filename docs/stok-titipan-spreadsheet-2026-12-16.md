# Stok bahan, titipan per tanggal & spreadsheet ala Excel (16 Desember 2026)

Permintaan user (7 butir) + daftar bahan PDF "List Bahan Baku, Dessert dan Snack Ruma" (57 item). Disetujui pemilik ("kerjakan semuanya"). Semua bersifat tambahan; tidak ada data yang dihapus/digeser, transaksi lama tidak dihitung ulang.

## Titipan per tanggal (butir 2, 3, 4)
- Tab **📅 Per tanggal** di `/titipan` (tampilan per barang): tabel barang × tanggal, pilih angka Sisa / Masuk / Terjual / Retur+rusak / Koreksi. RPC baca `pergerakan_titipan_harian(outlet, awal, akhir)` (maks. 93 hari), sumber sama dengan `rekap_titipan_barang` — diverifikasi sisa identik 14/14 barang UHB 1–15 Des.
- Klik sel → rincian tanggal itu, daftar catatan (edit/hapus lewat `ubah_titipan_masuk`/`hapus_titipan_masuk` yang sudah ada), tambah catatan pada tanggal itu, dan **hitung fisik per tanggal itu** (membuat koreksi delta pada tanggal tersebut).
- "⚖️ Sesuaikan stok" kini memilih **tanggal bebas** di dalam periode (sisa sistem dihitung sampai akhir tanggal itu).
- Riwayat: filter jenis (Barang masuk/Retur/Rusak/Koreksi) + barang, total masuk.
- Excel titipan mendapat sheet ketiga "Per tanggal" (format panjang, filter).

## Kartu stok bahan harian (butir 5)
- Tab **📅 Kartu Stok Harian** di `/stok/outlet` (satu outlet, maks. 93 hari): bahan × tanggal, stok awal, masuk, keluar penjualan (pemakaian resep − void), waste/marketing/keluar lain, SO/koreksi, sisa. RPC `kartu_stok_harian`; saldo direkonstruksi mundur dari stok sekarang (sama dengan `laporan_stok_outlet`, diverifikasi 33/33 bahan Kominot). Klik sel → rincian + tautan riwayat mutasi tanggal itu. Ekspor Excel. Hanya baca; koreksi tetap lewat Koreksi stok/SO.

## Pemeriksaan resep (butir 1, 6)
- Panel di tab Bahan & Stok `/stok/outlet`, RPC `cek_resep_menu(outlet, hari)`: menu terjual tanpa resep, menu titipan tanpa barang, resep memakai bahan terhapus, takaran janggal (< 0,5 g/ml), bahan tak terpakai. Tautan ke `/menu-varian/[id]`.
- Data yang diperbaiki (migrasi `20261216094000_data_bahan_resep_jelas.sql`): bahan baru **Air Mineral** (botol, harga pokok 0 — isi di Gudang); resep **Mineral Water** = 1 botol; **KSK Can Series** = 1 Set Can Bottle; **Lemonade** menunjuk Powder Lemonade lama yang sudah dihapus (takaran 0,007 = satuan pack) → dipindah ke Powder Lemonade aktif 4,48 gr (jumlah fisik sama), resep lama di-soft-delete. Stok/mutasi tidak berubah.
- Masih menunggu SOP takaran: menu HOT (7), Matcha Cookies, Cup, Teh Java, bahan KSK lainnya, Sea Salt 0,114 g, pemecahan kemasan per item, Donat/Croissant (perlu dijadikan barang titipan atau resep), 6 bahan beda satuan dengan PDF.

## Spreadsheet ala Excel (butir 7)
- Mesin rumus `hitungRumus` (`src/lib/rumus-sel.ts`, tanpa eval): + − × ÷ ^ %, rujukan sel & rentang, perbandingan, SUM/JUMLAH, AVERAGE, MIN, MAX, COUNT, ROUND/ROUNDUP/ROUNDDOWN, ABS, IF/JIKA, AND, OR; pemisah `;` atau `,`.
- Mode Spreadsheet Catatan Harian: judul kolom berhuruf (B · Tunai), baris rumus **fx** (lihat/ubah rumus), rumus tersimpan & ditampilkan lagi, dihitung ulang otomatis saat sel rujukan berubah (sel yang sudah beda saat dibuka ditahan sampai "Terapkan hasil rumus"), Ctrl+D isi ke bawah (rujukan relatif bergeser, `$` tetap), status bar Jumlah/Rata-rata/Min/Maks, **kolom bantu** (maks. 8) untuk catatan/hitungan sendiri.
- Penyimpanan: angka resmi tetap lewat `simpanKoreksi` (delta). Teks rumus & kolom bantu di tabel terpisah `lembar_bantu_harian` (per outlet/bulan, RLS baca `boleh_outlet`, tulis hanya RPC `simpan_lembar_bantu` owner/admin_pusat/finance/spv, versi optimistik, audit `log_aktivitas`). Rumus disimpan dalam bentuk tetap `{kunci_kolom@tanggal}` sehingga tetap benar walau urutan kolom diubah.
- Isian laporan (Proyeksi: persediaan, pembelian, beban, dll.) menerima rumus `=…`; dihitung saat keluar kotak, rumus ditampilkan kecil di bawah.

## Verifikasi
Tes: titipan-harian, kartu-stok-harian, rumus-sel (7), stok-outlet-view; uji Playwright halaman sementara (rumus, kolom bantu, Ctrl+D, galat, sel terkunci, tabel titipan & dialog). `foto-absen-panel` gagal juga di HEAD sebelum perubahan (bukan regresi).
