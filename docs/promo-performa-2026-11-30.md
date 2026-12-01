# Performa campaign promo — 30 November 2026

Halaman `/promo` memiliki tiga tab laporan: Transaksi, Performa Campaign, dan Rincian Menu. Filter outlet dan tanggal berlaku untuk semua tab; campaign dapat dipilih tanpa mengambil ulang data. Pilihan campaign dipertahankan saat formulir tanggal dikirim. PDF/Excel memakai data dan filter yang sama.

## Sumber dan perhitungan

RPC baca `performa_promo(o,d,s)` menggunakan otorisasi laporan promo existing, membatasi periode dan scope outlet. Proyeksi privat tidak mengembalikan HPP, katalog seluruh menu, hash resep, token, atau data pengguna. Tidak ada polling baru. Normalnya satu panggilan menggantikan laporan transaksi + kuota lama; laporan lama hanya fallback bila RPC baru gagal.

Harga, aturan, rincian unit, dan diskon berasal dari pesanan promo yang dibekukan. Nama menu berasal dari item transaksi. Hanya status lunas masuk agregat dan pemakaian kuota; void/hapus tetap dapat dilihat dalam daftar transaksi. Nilai normal/total bayar keranjang dibedakan dari nilai menu berpromo. Diskon ini sudah masuk laporan penjualan, bukan biaya baru.

Batas diskon dan voucher dialokasikan proporsional ke menu dengan largest remainder rupiah. Alokasi tepat menjumlah ke diskon aktual, bukan mengalikan diskon transaksi untuk setiap menu. Item yang melebihi kuota tidak ikut rincian menu berpromo. Voucher menggunakan satu unit kuota transaksi; semua menu keranjang ikut alokasinya. Bila snapshot harga tidak lengkap atau subtotal sudah dikoreksi sehingga berbeda, rincian tidak direka dari harga sekarang: muncul peringatan jumlah transaksi belum rinci.

## Kuota

Target per hari/per menu/per outlet atau bersama diambil dari **pengaturan saat ini**, ditulis jelas di layar dan ekspor. Pengaturan target historis tidak dibekukan pada transaksi lama; angka target bukan bukti konfigurasi pada masa lalu. Jadwal tanggal/hari, termasuk hari tanpa penggunaan, ikut target. Kuota gabungan 30/hari untuk tiga menu tetap 30/hari; tiga hari 90, bukan 270.

Pemakaian kuota bersama menjumlah seluruh outlet, meskipun filter penjualan hanya satu outlet. Item dan transaksi tidak dijumlah sebagai satu pencapaian persentase bila satuannya berbeda. Sisa dihitung setiap scope lalu dijumlah, sehingga kelebihan suatu hari tidak menutup sisa hari lain. Jam terpenuhi dihitung dari urutan transaksi lunas yang mencapai target saat ini. Reservasi belum lunas tidak masuk laporan ini; bukan indikator sisa kuota live POS.

## Ekspor dan validasi

PDF berisi grafik, ringkasan, tabel harian, rincian menu, kuota, dan transaksi lengkap; tabel otomatis berganti halaman. Excel menyediakan lima sheet dengan nilai angka tetap numerik. Ekspor bersifat baca saja.

Uji mencakup diskon cap Rp5.000, voucher sekali per transaksi, partial quota dan varian, status void/hapus, snapshot harga dan subtotal berbeda, otorisasi dan data sensitif, kuota bersama saat filter satu outlet, target tiga hari, serta kesamaan angka ekspor. QA browser memakai fixture tanpa mutasi, lebar 1440/1024/390/320, klik tab/filter/unduh PDF+Excel. PDF dirender, Excel diperiksa nilai numeriknya. Contoh produksi Kominot 30 November: empat transaksi, tujuh item promo, diskon Rp18.800; transaksi #13 subtotal Rp102.000, potongan Rp5.000, bayar Rp97.000.

Migrasi `20261130085259_promo_performa_campaign.sql` hanya menambahkan fungsi baca. Tidak mengubah transaksi, promo aktif, kuota kasir, stok, atau jurnal. Adviser keamanan tidak menambah kategori/temuan terkait fungsi baru (wrapper invoker, search_path kosong, anon tidak mendapat execute).
