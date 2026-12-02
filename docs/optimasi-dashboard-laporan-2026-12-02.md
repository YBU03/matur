# Optimasi dashboard, query, dan rincian laporan — 2 Desember 2026

## Perubahan

- `/dashboard`, `/dashboard-pos`, dan `/pantau-pos` memakai satu pemantau perubahan per halaman. Pembanding awal dibaca sebelum query dashboard agar perubahan bersamaan tidak terlewat.
- Realtime hanya memublikasikan penanda kecil `sinyal_dashboard`, bukan transaksi, pelanggan, pembayaran, atau arsip Excel. RLS mengikuti outlet pengguna; Marketing/Pemantau tetap memakai cakupan aksesnya sendiri.
- Pemeriksaan cadangan setiap 60 detik hanya membaca sidik penanda. Data halaman dihitung ulang jika sidik berubah, termasuk pergantian hari operasional. Tab tersembunyi/offline berhenti membaca; saat kembali, perubahan yang tertunda diperiksa. Pembaruan beruntun digabungkan, minimal lima detik antarpembaruan, dan refresh halaman dashboard tidak ditumpuk.
- Sumber pemicu mencakup transaksi/item/pembayaran, koreksi kas/pengeluaran/penjualan manual, stok/gudang/titipan, laporan resmi, master, SDM, dan proyek. Perubahan sumber tetap dihitung oleh RPC akunting yang sama. Form akunting dan POS tidak dipasang pemantau baru ini.
- `pantau_pos_periode` memeriksa cakupan outlet sekali dan mengagregasi transaksi harian sekali untuk enam rentang. Halaman Pantau POS tidak lagi memanggil ringkasan dua kali; permintaan detail dengan tanggal identik dideduplikasi hanya selama satu render.
- `ringkasan_penjualan` membawa kolom yang diperlukan, bukan seluruh baris beserta JSON sumber. Rumus, desimal, mode, outlet tersembunyi, dan hari operasional dipertahankan.
- Laporan harian memakai batas timestamp untuk setiap hari agar indeks waktu yang sudah ada dapat digunakan. Tidak menambah indeks tanpa kebutuhan yang terbukti.
- Rincian Penjualan dan Pergerakan Barang dimuat 100 baris dahulu lewat `laporan_rincian_halaman`. JSON rinci dirakit setelah pemilihan halaman. Tombol muat berikutnya atau muat lengkap tersedia; pencarian, urutan, total, serta ekspor aktif setelah rincian lengkap. Ekspor membaca paket maksimal 500 baris, dengan pemeriksaan revisi pada tiap paket dan di akhir. Jika ada perubahan/kegagalan, tidak mengunduh laporan parsial.
- Tabel layar menampilkan maksimal 100 baris per halaman. Total/pencarian/Excel/PDF tetap memakai seluruh hasil, bukan halaman yang terlihat. Preview tabel PDF maksimal 100 baris, dokumen PDF tetap lengkap. `beforeprint` menyiapkan semua baris, termasuk saat memakai menu cetak browser. Rincian yang belum lengkap tidak dicetak sebagai laporan utuh.
- Jalur baru Pergerakan Barang tidak memakai batas lama 5.000 baris. RPC lama tetap tersedia untuk kompatibilitas. Penanda gudang dipisahkan dari perubahan transaksi outlet agar penjualan berjalan tidak membatalkan pemuatan laporan gudang yang tidak terkait.

## Validasi

- 780 tes / 149 berkas lulus; tes tambahan mencakup kesamaan JSON lama–baru, batas hari, outlet tersembunyi, cakupan akses dan penolakan write/anon, koreksi, offline/hidden/resume, penggabungan refresh, serta konsistensi paket ekspor.
- Fixture SQL membandingkan seluruh rincian transaksi (termasuk impor, void, dihapus, pembayaran, diskon, dan desimal) dengan RPC lama; juga membuktikan 5.101 mutasi dapat diambil lengkap.
- Browser dengan data QA sintetis: 203 transaksi, 100 baris layar, pencarian transaksi terakhir, cetak 203 baris; Excel dan PDF menyertakan transaksi 203 serta total Rp2.030.000. Tidak ada page error. Sidik tetap tidak menimbulkan refresh; dua perubahan berikutnya masing-masing memicu pembaruan.
- Browser QA memakai respons RPC sintetis; bukan sesi kasir produksi dan bukan pengukuran pengiriman WebSocket perangkat outlet. Hak akses/query produksi diperiksa terpisah dengan role authenticated.
- Pengukuran awal satu eksekusi `pantau_pos_periode(null)` authenticated Owner: 5.604,884 ms / 98.738 shared hit blocks. Ini pembanding satu query, bukan persentase penghematan CPU seluruh sistem.
- Build/lint dan pemeriksaan produksi dicatat setelah penerapan.

## Batas perubahan

Tidak mengganti rumus keuangan, transaksi, setoran aktual, harga, stok fisik, atau sumber laporan resmi. Tidak melakukan refresh paksa/logout perangkat POS. Angka kartu dashboard merupakan snapshot pada waktu “Update” yang ditampilkan; pembanding kemarin juga mengikuti waktu pembaruan itu. Pemantau halaman lain di luar tiga dashboard tersebut tetap memakai perilaku sebelumnya. Panel CPU/RAM/disk admin bukan bagian rilis ini.

## Pemulihan

Rollback aplikasi ke rilis sebelumnya dapat dilakukan tanpa menghapus metadata baru. Definisi read-RPC sebelum optimasi tersimpan sebagai fixture SQL pengujian; pemulihan harus memakai definisi tersebut setelah memeriksa bahwa tidak ada perubahan lain yang lebih baru. Jangan mengubah data keuangan untuk memulihkan optimasi baca.

## Hasil penerapan database

Migrasi produksi: `20261202012555_optimasi_dashboard_query`, `20261202012600_sinyal_dashboard_ringan`, `20261202012605_laporan_rincian_bertahap`.

- Sesudah optimasi, pengukuran query yang sama: **263,465 ms / 8.089 shared hit blocks**, dibanding sebelumnya **5.604,884 ms / 98.738 blocks**. Dua pengukuran terpisah; cache/beban server dapat memengaruhi hasil.
- Tiga hash JSON produksi sebelum/sesudah identik: ringkasan Kominot Oktober `e374b2c4b9724eb43a9997192676231d`; harian Kominot Oktober `8b38751c807adca40a6c5a1426be8929`; transaksi UHB 22–23 November `e948157dd04643b0022aaf32f16300b4`.
- Finance dapat memuat 61 rincian UHB 22–23 November lewat RPC baru; setiap nilai/baris identik dengan RPC lama. Finance dapat membaca sidik dan tidak mempunyai izin INSERT metadata.
- Build produksi lokal dan ESLint lulus. Setelah penyesuaian nama migrasi ke riwayat server, keenam tes baru dijalankan ulang dan lulus.
- Advisor keamanan ditinjau. RPC rincian baru memang `SECURITY DEFINER` untuk proyeksi lintas tabel yang diotorisasi: menyalin guard peran/outlet dari RPC lama, membatasi jenis/rentang/ukuran halaman, mencabut PUBLIC/anon, serta memberi EXECUTE hanya authenticated. Tidak membuka tabel sumber atau schema privat kepada klien.

Pemuatan laporan yang ditinggalkan/diganti periodenya dibatalkan dengan AbortController, termasuk penghentian paket selanjutnya. Tes pembatalan tambahan lulus; total cakupan menjadi 781 tes (780 suite sebelumnya + 1 tes pembatalan).
