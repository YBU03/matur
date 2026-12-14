# Status salinan Matoer untuk MySQL Hostinger

Status ini untuk branch migrasi terpisah. Produksi tetap memakai Hostinger untuk web dan Supabase untuk database sampai seluruh gerbang cutover lulus. Tanda centang berarti keluaran tahap itu sudah dibuat dan diuji sesuai keterangan, **bukan** berarti seluruh migrasi selesai.

- [x] **1. Salinan kode dan pembanding POS** — branch terpisah mengikuti kode produksi 14 Des 2026; inventaris sumber diperbarui; query sumber POS per outlet/bulan berjalan baca saja; 6 uji alat rekonsiliasi lulus.
- [x] **2. Rancangan skema inti POS** — metadata aktif 4 tabel/107 kolom, enum, dan constraint sumber disimpan tanpa data bisnis; generator menghasilkan DDL MySQL 8.4 untuk outlet, sesi kas, transaksi, dan item pada database uji. Uji generator memeriksa seluruh kolom, tipe nominal, ID, dan penolakan tipe tak dikenal. Ini **skema salinan awal**, belum diuji pada server MySQL nyata dan belum memuat dependensi tabel lain.
- [x] **3. Jalankan skema pada MySQL uji** — DDL empat tabel berhasil pada MySQL 8.4.13 lokal tanpa port TCP. Data contoh sintetis menguji indeks, FK, ID transaksi offline unik, nominal BIGINT tepat, JSON array, status/kuantitas tidak sah, presisi waktu, kolasi utf8mb4, dan zona UTC. Tidak ada data bisnis disalin dan aplikasi produksi tidak diarahkan ke database uji. Salin data sumber yang disamarkan serta rekonsiliasi isinya tetap pekerjaan tahap berikutnya.
- [ ] **4. Identitas dan izin** — fondasi MySQL, uji negatif izin/sesi, kompatibilitas bcrypt sintetis, dan prototipe login/logout/OTP sandbox sudah lulus. OTP sekali pakai dan penebusan bersamaan diuji atomik di MySQL. Masih perlu audit hash data nyata tanpa membocorkan rahasia, pengiriman OTP/reset aman, pembatasan permintaan, cookie/CSRF, proteksi semua endpoint, dan uji end-to-end sebelum tahap ini dicentang.
- [ ] **5. Kasir dan transaksi** — katalog/harga, shift, promo, voucher, checkout atomik, idempotensi transaksi offline, void dan koreksi; uji struk dan tidak ada transaksi ganda.
- [ ] **6. Stok dan akunting** — resep, stok, kiriman, HPP, kas, biaya, catatan harian, laporan, bagi hasil, BEP; angka sumber dan salinan harus cocok.
- [ ] **7. Layanan pendukung** — file privat/nota, absensi, Realtime, pengingat, cron, notifikasi dan integrasi pembayaran.
- [ ] **8. Latihan pindah dan cutover** — salin penuh, rekonsiliasi per ID/outlet/periode, uji beban, backup dan pemulihan, satu jalur penulisan, pemantauan setelah pindah.

Tahap 3 diuji pada MySQL lokal yang terpisah; hasilnya dicatat di `reports/pos-core-stage3-smoke.md`. Tanpa rekonsiliasi seluruh data dan uji alur aplikasi, tanggal cutover belum dapat ditetapkan. Tidak ada kredensial atau isi tabel bisnis dalam folder ini.
