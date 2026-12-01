# Sinkronisasi POS dan antrean barista — 1 Desember 2026

Scope yang disetujui: optimasi antrean transaksi lokal dan pembaruan daftar barista, tanpa refresh paksa. Mesin checkout, harga, stok, promo, shift, modal, dan catatan akunting dipertahankan. Pemeriksaan status POS 30 detik, kartu omzet, dashboard, query laporan, dan panel kesehatan sistem belum dioptimalkan pada tahap ini.

## Sinkronisasi transaksi

`PosAntrean` mencoba antrean tersimpan saat dibuka, ketika antrean lokal berubah (debounce 300 ms), koneksi kembali, tab terlihat kembali, atau kasir memilih Kirim sekarang. Pemeriksaan lokal cadangan berjalan setiap 30 detik, tetapi hanya mencoba transaksi jika ada antrean. Ini juga menemukan antrean dari tab lain.

Transaksi tetap disimpan sampai server mengembalikan receipt, memakai client_id dan izin yang sama. Kesalahan penjualan tidak membuat retry tanpa jeda. Satu proses sinkronisasi per tab tetap dijaga. Transaksi baru yang masuk selama proses akan ditangani setelah proses itu selesai.

`kirimCheckout` menandai client_id yang sedang dikirim sampai response JSON selesai; background melewati transaksi tersebut agar tidak berlomba dengan pembayaran aktif. Request POST `/api/pos/transaksi` dan payload checkout tidak berubah. Kegagalan laporan perangkat tidak mencegah pengiriman transaksi dalam proses yang sama.

Laporan perangkat dikirim saat daftar client_id/beku berubah atau heartbeat 60 detik jatuh tempo, termasuk ketika tab tersembunyi. Batas ini menjaga kompatibilitas dengan pemeriksaan shift yang menganggap antrean perangkat kedaluwarsa setelah 2 menit (`20261026070831_pos_alur_shift_opsional.sql`). Antrean kosong tidak lagi mengirim dua laporan setiap 15 detik.

Tidak menghapus IndexedDB, cache, keranjang, izin, atau snapshot. Transaksi tertunda tetap dapat dikirim ketika tab tersembunyi, sejauh browser mengizinkan proses latar belakang.

## Antrean barista

`Queue` mempertahankan daftar di state lokal dan identitas kartu berdasarkan id. Refresh halaman 5 detik dihapus. Server action `muatAntreanBarista(expectedOutlet)` memvalidasi peran POS dan kecocokan outlet aktif sesi; filter asli/lunas/belum diambil/12 jam mengikuti halaman semula. Kesalahan pembaruan mempertahankan daftar terakhir, bukan menggantinya dengan daftar kosong. Perubahan status lokal meminta daftar baru tanpa `router.refresh`.

Tabel `sinyal_antrean_pos` hanya menyimpan outlet_id, revisi, dan berubah_at: satu baris per outlet, bukan log setiap transaksi. Trigger privat pada transaksi dan item_transaksi mengubah penanda dalam transaksi database yang sama, termasuk koreksi, void, dan penghapusan. Hanya tabel sinyal ini yang ditambahkan ke publikasi Realtime. Payload transaksi tidak dipublikasikan dan subscription dashboard lama tidak ikut diaktifkan.

Akses SELECT hanya untuk authenticated dengan RLS `boleh_outlet`, sama dengan transaksi. Browser tidak diberi hak tulis, anon tidak boleh membaca, dan fungsi trigger privat tidak dapat dipanggil client.

Client mendengarkan sinyal sesuai outlet, memakai debounce 400 ms dan satu pembacaan aktif dengan pemeriksaan susulan bila ada perubahan selama proses. Realtime sehat memakai rekonsiliasi cadangan 120 detik; koneksi belum tersambung/gagal memakai cadangan 30 detik. Tab tersembunyi atau offline tidak mengambil daftar dari server. Saat kembali terlihat/online, daftar segera dicocokkan. Subscription tetap terhubung saat tab tersembunyi, tetapi event tidak memicu pembacaan data.

Bunyi pesanan dan fungsi cetak/navigasi dipertahankan. Pembaruan jam lokal bukan panggilan server.

## Perkiraan permintaan saat diam

Angka berikut berasal dari interval kode, bukan pengukuran CPU aktual:

| Bagian | Sebelum | Sesudah |
| --- | --- | --- |
| Laporan perangkat | 480/jam, dua kali tiap 15 detik | Sekitar 60/jam heartbeat, turun 87,5% saat antrean kosong stabil |
| Antrean barista | 720 refresh halaman/jam | Sekitar 30 pembacaan daftar/jam saat Realtime sehat dan tidak ada perubahan |

Cadangan barista ketika koneksi Realtime gagal maksimal sekitar 120 pembacaan/jam, ditambah aksi/event/resume. Penurunan permintaan tidak berarti persentase penurunan CPU yang sama. Pemeriksaan status POS dan pemicu lain masih ada.

## Rilis dan rollback

Migrasi additive `20261201072745_antrean_barista_realtime.sql` memakai lock_timeout 3 detik agar tidak menunggu lock panjang. Tidak ada backfill transaksi atau perubahan data akunting. Protokol checkout lama tetap kompatibel. Jika trigger perlu dilepas, hanya lepaskan dua trigger sinyal khusus ini; jangan menghapus transaksi atau riwayat.

Tidak ada tambahan reload/logout/redirect saat deploy dan service worker tidak diubah. Tab lama dapat menjalankan interval lama sampai dimuat ulang secara biasa ketika kasir senggang. Jangan memaksa refresh saat transaksi berjalan. Kompatibilitas deployment mengikuti mekanisme platform yang tersedia, bukan jaminan bahwa jaringan tidak pernah gagal.

## Validasi

- Full suite 772 tes/144 file PASS. Setelah penyesuaian heartbeat 1 menit, 12 tes terkait diulang PASS, termasuk satu tes tambahan untuk tab tersembunyi. Uji tambahan label koneksi saat online kembali juga PASS (12 tes Queue). Total 774 tes unik, 16 baru.
- Cakupan tambahan: event antrean, heartbeat kosong, online/offline, retry gagal tanpa loop, guard pembayaran aktif, penggabungan event Realtime, pause/resume, kegagalan pembaruan, identitas kartu/scroll, scope sesi server, serta trigger/RLS SQL.
- Browser lokal pada 1280/1024/390 px: 24 kartu sintetis, 65 detik waktu virtual, satu navigasi dokumen, scroll bertahan, tanpa overflow. POST diblokir dan koneksi Supabase memakai placeholder, sehingga tidak mengirim pesanan produksi. Delivery WebSocket terautentikasi pada perangkat outlet belum diuji agent; fallback tetap tersedia.
- Migrasi produksi, publikasi sinyal, RLS, dan hak akses diverifikasi. No-op update transaksi Demo di dalam BEGIN/ROLLBACK menghasilkan satu sinyal; setelah rollback tidak ada sinyal Demo tersimpan atau perubahan uji yang menetap.
- Advisor tidak menambah kategori peringatan terkait fitur ini. Temuan lama di luar scope tetap ada.
- Halaman QA dihapus dan middleware dipulihkan. Sisa tipe halaman QA sempat terdeteksi oleh TypeScript; cache build lokal dipindahkan lalu build bersih dan pemeriksaan tipe diulang.
