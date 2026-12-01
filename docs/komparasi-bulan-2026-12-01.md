# Komparasi bulan dan tanggal — 1 Desember 2026

Dashboard POS → Komparasi → Antar periode mendukung pilihan bulan dan tahun A/B terpisah (September vs Oktober, Oktober vs November, lintas tahun). Mode antar outlet tetap memakai satu rentang yang sama. Pengaturan disimpan di URL setelah tombol **Tampilkan perbandingan**; perubahan satu kolom tidak memuat ulang halaman. Rentang tidak lengkap, tanggal tidak valid/terbalik/mendatang, dan rentang lebih dari 366 hari ditolak dengan pesan. Bulan berjalan sampai hari ini WIB; pilihan bulan sebelumnya mengikuti kalender, bukan menggeser 30/31 hari ke tengah bulan lain.

Sumber: laporan_bulanan asli, tidak dihapus, mitra_disetujui=true, melalui klien server dengan RLS yang sama. Draft laporan_internal tidak ikut. Kolom arsip Excel besar tidak diambil. Mode simulasi hanya POS simulasi. Pilihan outlet tetap mengikuti loadDashboardPos dan tampil_dashboard_pos.

Rentang dibagi menjadi bagian per bulan. Laporan resmi menggantikan POS untuk bagian bulan penuh yang sama; keduanya tidak dijumlahkan. Bagian tanpa laporan resmi memakai ringkasan_penjualan. Bila terdapat dua laporan resmi pada outlet/bulan sama, perbandingan dihentikan untuk ditelusuri. Gagal membaca sumber juga menghentikan hasil, tidak menggantinya dengan nol.

Jika rentang memotong bulan yang mempunyai laporan resmi, tampil penjelasan agar memilih bulan penuh. Total bulanan tidak diprorata menjadi tanggal atau dicampur dengan sebagian POS lama. Rincian struk/cup/menu/jam dan tren harian tidak diciptakan dari ringkasan bulanan. Ini batas cakupan data sumber, bukan penjualan nol. Komparasi POS tanpa laporan resmi tetap menggunakan tampilan detail sebelumnya; badge pertumbuhan tambahan disembunyikan bila periode pembandingnya menyentuh laporan resmi.

Tampilan ringkasan keuangan: kartu A/B dengan diagram batang omzet, jumlah hari, tautan sumber resmi, tabel omzet setelah diskon, rata-rata harian, diskon, HPP, laba bersih resmi, selisih A−B dan persentase berbasis B (B=0 → tidak terdefinisi). HPP laporan dari persediaan/pembelian; HPP POS dari transaksi/resep, dijelaskan di tampilan. Laba bersih kosong jika ada bagian yang hanya POS. Nominal asli tidak diubah; angka turunan ditampilkan maksimal dua desimal. Tabel dapat digeser pada layar kecil.

Verifikasi data produksi baca-saja sebagai Owner: Kominot September omzet Rp84.802.594, Oktober Rp88.535.871; kenaikan Oktober Rp3.733.277 (~4,40%). Laba Oktober Rp28.073.805,81 tetap desimal asli. Tidak ada mutasi database, perubahan hak akses, atau migrasi.

Pengujian: helper kalender (kabisat, pergantian tahun, bulan berjalan, validasi tanggal), pemisahan sumber tanpa duplikasi, penolakan potongan laporan bulanan, presisi nominal, pembacaan server resmi/POS, kegagalan sumber, serta interaksi form (tidak navigasi sebelum submit; mode simulasi dipertahankan). Playwright pada 1440/1024/390/320 px memverifikasi input dan tidak ada overflow halaman; tabel mempunyai scroll sendiri.
