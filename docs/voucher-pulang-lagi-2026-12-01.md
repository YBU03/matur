# Voucher Pulang Lagi — 1 Desember 2026

Perbaikan form `/promo`: validasi nama, outlet, periode, pilihan menu dan bilangan rupiah/kuota sebelum menyimpan atau meminta konfirmasi aktivasi. Error validasi dan server berada dalam footer sticky bersama tombol Simpan, sehingga tidak tersembunyi saat menggulir.

Voucher memiliki tombol `Gunakan semua menu & varian`: mengisi daftar ID menu/kemasan aktif yang saat ini tersedia (maksimal 200), mengosongkan pembatasan varian, dan memilih minimum berdasarkan total keranjang. Cakupan tetap eksplisit, bukan kategori dinamis; menu baru harus ditambahkan lagi. Jika sudah ada pembatasan varian, mengganti semuanya memerlukan konfirmasi. Nilai, outlet, periode dan status aktif tidak diubah oleh tombol ini. Saat beralih ke jenis Voucher belanja, dasar minimum default menjadi total keranjang; membuka voucher lama tidak mengganti nilainya.

Ketentuan Pulang Lagi: Rp5.000 sekali per transaksi, minimal subtotal keranjang Rp35.000 sebelum potongan, semua menu/varian yang terdaftar, tidak digabung diskon manual/promo lain, 30 Nov–7 Des 2026 (WIB). Pengguna menentukan Kominot sebagai outlet saat ini; fitur umum tetap dapat digunakan di outlet lain.

Uji UI: pilihan kosong tidak memanggil server/konfirmasi aktivasi; pilih semua lalu simpan mempertahankan nominal/periode/outlet; error server tetap terlihat. Uji SQL mesin produksi melalui PGlite: buat/edit voucher, batas tanggal, subtotal Rp30.000 ditolak, Rp35.000 bayar Rp30.000, Rp40.000 bayar Rp35.000, varian tambahan subtotal Rp37.000 bayar Rp32.000, diskon manual gabungan ditolak. Tidak mengubah mesin transaksi atau jurnal.

Konfigurasi produksi dibuat melalui RPC `simpan_promo` pada 1 Desember setelah dry-run rollback: id `5c7f281a-de53-47f2-bfd2-81e8432c7e91`, aktif untuk **Kasir langsung Kominot**, 48 menu/kemasan, seluruh varian, tanpa batas kuota yang tidak disebutkan pada voucher, batas potongan Rp5.000, tidak boleh diskon manual. Tidak mengubah promo NGOPAG atau transaksi lama. Tidak ada pembatasan/validasi nomor seri voucher fisik baru yang ditambahkan.

Harga kasir produksi yang diperiksa untuk simulasi: Cappucino Rp20.000, Black Coffee Rp15.000, KSK Rp23.000, Salted Caramel Latte Rp28.000, Chocolate Rp22.000, Mineral Water Rp5.000. Belanja KSK+Mineral Rp28.000 belum memenuhi; Cappucino+Black Coffee Rp35.000 bayar Rp30.000; KSK+Salted Caramel Rp51.000 bayar Rp46.000; Cappucino+Chocolate+Mineral Rp47.000 bayar Rp42.000.
