# Tampilan analisis penjualan — 2 Desember 2026

Halaman `/analisis-penjualan` memakai header identitas Matoer, tab berbentuk pill, panel filter yang dikelompokkan, tombol unduhan berikon, dan kartu KPI dengan hierarki omzet bersih, transaksi, jumlah unit serta diskon. Penjualan kotor dan rata-rata ditampilkan terpisah agar nilai lebih mudah dibaca.

Grafik baru:
- Area/garis harian: omzet bersih dan diskon; bisa diganti menjadi batang jumlah transaksi.
- Donut kontribusi omzet bersih dari nota promo dan nonpromo, beserta nominal, jumlah transaksi dan persentase. Ini nilai seluruh nota yang menggunakan promo, bukan hanya harga menu promonya.
- Batang perbandingan dua periode: kotor, bersih dan diskon, atau jumlah transaksi. Ringkasan perubahan nominal/persen A→B ditampilkan lebih awal. Basis A nol tetap diberi keterangan, tidak dipaksakan menjadi persen.
- Penanda hari beromzet tertinggi.

Setiap grafik menyediakan tampilan tabel. Tanggal menggunakan seri hari operasional dari ringkasan server, melengkapi nol hanya untuk tanggal/hari yang dipilih. Tidak mengarang nilai kotor dari net+diskon; data impor bisa memiliki penyesuaian. Komposisi memakai ringkasan lengkap, bukan halaman rincian yang sedang terlihat.

Grafik dimuat sebagai komponen dinamis, memakai data hasil filter yang sudah tersedia, tanpa polling atau query tambahan. Animasi grafik dimatikan. Kanvas grafik membatasi tooltip agar koordinat tooltip lama saat resize tidak membuat halaman melebar. Tidak ada perubahan RPC, database, perhitungan transaksi, hak akses, reservasi voucher atau proses ekspor.

Validasi:
- Unit: isi hari kosong sesuai pilihan hari, pergantian bulan, nominal komposisi dari ringkasan penuh, dan data kosong.
- Browser desktop1440, tablet800, HP390: kartu dan grafik, toggle omzet/transaksi, grafik/tabel, perbandingan A–B, resize tanpa overflow, kondisi kosong tanpa NaN, tanpa error JavaScript.
- Fixture513transaksi: ringkasan grafik tidak berubah setelah membuka halaman2; Excel dari halaman2 tetap mencakup513baris dan total bersih Rp20.930.000.
- Semua fixture/route sementara dan perubahan actions/middleware untuk pengujian dipulihkan sebelum build/commit.
