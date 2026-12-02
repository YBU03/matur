# Voucher fisik dan analisis penjualan — 2 Desember 2026

Voucher cakupan transaksi sekarang ditukar secara sengaja lewat centang **Tukar voucher**. Voucher tidak pernah dipilih otomatis. Promo per menu tetap mengikuti perilaku sebelumnya. Hanya satu promo per nota; voucher mengganti promo yang sedang dipakai.

Kasir melihat subtotal, potongan voucher, dan total bayar. Melepas centang langsung melepas potongan dan tidak menggantinya dengan promo otomatis. Pilihan voucher tetap menunggu jika reservasi gagal/kuota habis/waktu berakhir/kanal tidak cocok; kasir dapat mencoba ulang atau melepasnya untuk melanjutkan normal. Checkout tunai, split, dan pembukaan QRIS memeriksa pilihan voucher sebelum melanjutkan. Respons keranjang lama diabaikan, termasuk selama debounce. Tidak ada refresh paksa, logout, perubahan modal atau penguncian shift.

Contoh Pulang Lagi (minimum Rp35.000, potongan Rp5.000 sekali per transaksi):

| Keranjang | Voucher dipilih dan sah | Centang dilepas |
| --- | --- | --- |
| Rp35.000 | Rp30.000 | Rp35.000 |
| Rp40.000 | Rp35.000 | Rp40.000 |
| Rp50.000 | Rp45.000 | Rp50.000 |
| Rp151.000 | Rp146.000 | Rp151.000 |

Di bawah minimum, voucher tidak menjadi potongan; pilihan tidak dihapus diam-diam. Kasir harus melepas centang jika ingin melanjutkan normal. Server tetap menentukan harga dan validasi resmi.

Audit baru merekam reservasi dipesan/dipakai/dilepas, pengguna, outlet, transaksi, subtotal, potongan, waktu dan alasan pelepasan. Pelepasan kasir dibedakan dari perubahan keranjang, respons usang, perubahan harga dan penutupan halaman. Klien versi lama masih kompatibel; pelepasannya diberi label sistem/klien lama. Hanya perubahan setelah migrasi yang memiliki audit baru, bukan riwayat yang direka ulang.

## Analisis & Unduhan Penjualan

Menu `/analisis-penjualan` tersedia bagi Owner, Admin Pusat, Akunting, HRD dan Marketing sesuai penugasan outlet. Tab Data Penjualan dan Perbandingan Promo berbagi filter outlet, rentang tanggal/pilih bulan, hari ISO, jam WIB, kanal dan promo/voucher. Kosongkan filter promo saat membandingkan keseluruhan penjualan sebelum dan sesudah campaign.

Tanggal menggunakan hari operasional mulai 03.00 WIB. Filter 07.00–10.00 berarti mulai 07.00 sampai **sebelum** 10.00, tidak termasuk transaksi tepat 10.00. Rentang lewat tengah malam didukung. Data impor tanpa jam terpercaya dikecualikan dari filter jam dan jumlahnya ditampilkan. Jumlah item yang tidak tersedia ditandai, tidak dikarang sebagai cup.

Ringkasan meliputi transaksi lunas asli, item/unit, kotor, diskon, bersih, nilai per struk, hari terpilih termasuk nol transaksi, nilai per hari, serta promo/nonpromo. Perbandingan menampilkan selisih dan persen; basis nol tidak menjadi persentase tak terhingga. Grafik harian dan grafik perbandingan PDF membantu membaca tren, bukan klaim sebab-akibat promo.

Rincian dibaca 500 transaksi per halaman dengan urutan waktu+ID. PDF/Excel mengambil seluruh halaman dan memeriksa revisi sebelum mengunduh; perubahan data mengharuskan muat ulang, tidak menghasilkan berkas parsial. Excel menyediakan lembar A/B dan perbandingan; PDF menyediakan ringkasan, rincian lengkap dan perbandingan. Tidak ada polling baru. HPP, laba, nama pelanggan, nomor kontak dan identitas kasir tidak ditambahkan ke akses Marketing.

## Pemeriksaan

- Uji React: voucher tidak otomatis; uncheck; respons terlambat; kegagalan reservasi tetap dipilih; total akhir.
- Uji PGlite: WIB 07–10, impor tanpa jam, void/simulasi, filter dan scope, revisi berubah, 514 baris lintas halaman; audit lepas berulang idempoten dan terikat pemilik.
- Mesin promo lama diuji lagi dengan trigger audit aktif; skenario voucher, batas minimum, varian dan larangan penumpukan tetap lolos.
- Browser data uji 513 transaksi: halaman terakhir terbaca; unduh dari halaman 2 tetap memuat 513 baris dengan bersih Rp17.955.000. Perbandingan A 3 baris/B 513 baris lengkap di Excel dan PDF, termasuk transaksi terakhir. Tampilan desktop/tablet/HP, tanpa overflow halaman HP atau error JavaScript. PDF 24 halaman dirender dan diperiksa.
- SQL produksi dibaca sebagai Marketing dan Finance, bukan service role. UHB 1 Desember: 31 transaksi, kotor Rp1.215.000, diskon Rp50.000, bersih Rp1.165.000, 56 item; cocok persis dengan sumber. Sepuluh transaksi voucher masing-masing Rp5.000.
- Security advisor tidak menambah temuan dibanding baseline. RPC publik memakai invoker, implementasi privat memeriksa akun aktif dan penugasan.

Dua transaksi UHB 1 Desember (#11 dan #13) memiliki reservasi sebelumnya yang sudah dilepas tanpa audit alasan versi lama. Ini kandidat pemeriksaan, bukan bukti voucher fisik diterima. Nominal historis tidak dikoreksi tanpa konfirmasi.
