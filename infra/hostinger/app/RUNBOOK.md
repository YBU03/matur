# Alih hosting Matoer ke VPS — tahap 1

**Status: kit persiapan, belum teruji pada VPS. Bukan persetujuan untuk mengganti DNS sekarang.** Backend Supabase, Auth, Storage, Realtime, Edge Functions dan Cron tetap di sumber lama. Tidak menjalankan MySQL sebagai backend aplikasi tahap ini.

## Yang sudah diketahui dari kode

- `android/app/build.gradle.kts`: BASE_URL `https://matoer.id`, START_PATH `/pos`. MainActivity mempertahankan cookie dan menerima host matoer.id/subdomain HTTPS. Tidak ada perubahan Android pada kit ini, sehingga tidak perlu menerbitkan APK baru hanya untuk mengganti IP hosting.
- Tetap uji APK yang **benar-benar terpasang**, bukan menganggap semua tablet sama dengan sumber repo. Uji printer, struk ulang, riwayat, unggah, login dan antrean offline.
- Next.js saat ini 15.5.27, React19; proses `next start` memerlukan build dan node_modules yang sesuai lockfile. Jangan mengganti versi framework sekaligus saat cutover.
- Environment sumber: public Supabase URL/key, **PIN_PEPPER yang sama persis**, serta seluruh variabel VAPID/PUSH bila fitur push dipakai. Public variables dibekukan saat build; runtime env saja tidak dapat menggantinya.

## Persiapan SEBELUM jendela 03.00–07.00

1. VPS tersedia: IP, lokasi, kapasitas, username/port SSH, fingerprint diverifikasi, public key dipasang. Password/private key tidak dikirim di chat. Tentukan pemilik backup, insiden, dan akses DNS. Backup server di luar VPS dengan uji restore.
2. Pasang versi Node LTS yang kompatibel dengan Next15 dan lockfile; pin versi yang dipakai build dan runtime. Nginx, TLS dua hostname, firewall hanya membuka SSH/HTTP/HTTPS sesuai kebutuhan. Aplikasi port3000 loopback; MySQL sandbox3307 loopback. Jangan membuka port database ke internet.
3. User layanan `matoer`, direktori `/srv/matoer/releases/<sha>`, symlink `/srv/matoer/current`, folder aset gabungan `/srv/matoer/assets/_next/static`. Environment `/etc/matoer/runtime.env` root-owned0600; jangan simpan dalam repo/backup tanpa enkripsi atau folder publik.
4. Tinjau template `.service.example`/Nginx; sesuaikan lokasi binary Node, SAN sertifikat, hak akses, resource dan batas waktu berdasarkan server sebenarnya. `systemd-analyze verify` dan `nginx -t` di server wajib lulus sebelum layanan diaktifkan. Nginx perlu baca aset bersama (misal root:www-data, direktori0750/file0640), bukan rahasia atau seluruh rilis. User aplikasi hanya menulis cache dalam releases.
5. Siapkan hostname uji di bawah matoer.id dan sertifikatnya (sesuaikan server_name template). Default backend uji; jangan transaksi sintetis ke Supabase produksi. Tidak mengaktifkan cron/worker kedua di VPS; cron Supabase existing tetap satu.
6. Build pada runner Linux/arsitektur sama dengan VPS, dari SHA spesifik dan `npm ci` sesuai lockfile. Environment build/runtime diperiksa tanpa mencetak rahasia. Transfer artifact secara privat; jangan unggah hasil build yang mengandung kunci Server Actions ke artifact publik repo. Jangan membangun di VPS yang sedang melayani outlet.
7. Jalankan pemeriksaan di folder rilis, dengan environment dimuat secara aman oleh pengelola layanan/CI:
   ```sh
   node scripts/migration/preflight-hosting.mjs
   node scripts/migration/smoke-hosting.mjs https://HOSTNAME-UJI
   ```
   Preflight hanya keberadaan artifact/format environment. Smoke hanya GET4endpoint, tanpa login/POST/transaksi/isi respons. Status200 saja tidak membuktikan checkout/akunting benar. Redirect sengaja gagal supaya pengujian tidak tanpa sadar kembali ke hosting lama.
8. Rehearsal: uji login outlet/Owner/Finance dan batas outlet, PIN, modal/tutup kas, voucher/promo, tunai/QR yang didukung, struk Bluetooth/ulang, offline lalu retry tanpa duplikasi, pengeluaran, catatan harian, eksporPDF/Excel, foto/nota privat, WA, push dan callback BNI/SNAP sandbox. Catat hasil, SHA build, versi APK/device dan pemilik verifikasinya.

## Pengaman sesi tablet lama — wajib dibuktikan

Domain tetap **tidak cukup** untuk menjamin sesi yang sudah terbuka kompatibel dengan build baru. Build Next memiliki Server Action IDs/key; klien lama bisa meminta aksi yang tidak ada di build baru. Menyamakan `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` tidak menjamin ID/implementasi kompatibel. Jangan mengambil kunci dari log dan jangan menyalin `.env` ke publik.

- Jangan clear data aplikasi, cookie, IndexedDB atau service worker untuk memaksa pindah. Jangan membuat kode force-refresh/logout. Aset lama harus tetap tersedia untuk tab yang terbuka; gabungkan hashed static assets dari artifact rilis yang disimpan, jangan hapus saat cutover. Ini membantu chunk loading tetapi **tidak menyelesaikan Server Action skew** dengan sendirinya.
- Uji sesi APK yang sudah terbuka sebelum alih host, termasuk keranjang dan antrean pending. Bukti ini masih **belum ada** sebelum VPS dan tablet tersedia.
- Jika klien lama tidak kompatibel, cutover hanya setelah semua transaksi selesai tersinkron dan ada rencana buka ulang aplikasi secara terkoordinasi di jam sepi yang disepakati outlet. Ini bukan force reload dari kode. Bila belum dapat disepakati/dibuktikan, tunda cutover.
- Origin browser menentukan cookie/IndexedDB. Pertahankan masing-masing origin `matoer.id`/`www.matoer.id` yang benar-benar dipakai; jangan sekaligus mengubah canonical redirect. Verifikasi sertifikat kedua host dan URL callback sebelum DNS berubah.

## Jendela kerja yang disarankan (bukan jaminan selesai 4 jam)

| Waktu WIB | Kegiatan / syarat |
|---|---|
| Sebelum malam perpindahan | Semua langkah persiapan dan rehearsal lulus, data source tetap Supabase, rollback tertulis dan endpoint lama tetap aktif. Catat TTL/DNS lama termasuk A/AAAA/CNAME; TTL lama perlu waktu untuk kedaluwarsa. |
| 03.00–03.30 | Konfirmasi outlet, antrean pending, backup serta kesiapan server. Jangan mulai provisioning dari nol pada jendela ini. |
| 03.30–04.30 | Smoke hostname uji, sesi/tablet lama dan pemeriksaan fungsi; keputusan lanjut/tunda. |
| 04.30–05.30 | Bila semua gate lulus, alih DNS dan verifikasi kedua hostname dari lebih dari satu jaringan. Jangan menganggap propagasi DNS instan atau semua tablet pindah bersamaan. |
| 05.30–06.00 | Cek login, transaksi riil sesuai operasional yang disepakati, printer, sinkronisasi dan akunting. Tidak membuat transaksi palsu produksi. |
| **06.00** | Batas keputusan: bila gate gagal, rollback hosting sebelum jam buka. TTL/DNS membuat rollback tidak instan; endpoint lama dan VPS harus tetap aman selama masa campuran. |
| 06.00–07.00 | Pantau error/latensi, konfirmasi outlet dan pastikan sumber data tetap tunggal. |

## Rollback hosting

- Catat konfigurasi DNS dan deployment lama sebelum perubahan. Jangan menghentikan Vercel sebelum seluruh gate lolos serta masa observasi selesai. Pastikan tenggat/billing sebenarnya, jangan hanya mengandalkan tanggal chat.
- Kembalikan routing/DNS sesuai catatan; jangan mengganti database. Pertahankan kedua endpoint sementara karena cache DNS. Rilis VPS sebelumnya tetap tersedia; rollback symlink dan restart adalah tindakan terpisah yang harus diuji di server.
- Jangan rollback kode melewati migrasi database yang tidak kompatibel. Tahap ini tidak mengubah DB. Hindari dua scheduler dan jangan menyelesaikan pembayaran hanya berdasarkan HTTP callback diterima.
- Bila muncul transaksi pending/error, telusuri ID/idempotency dan rekonsiliasi terhadap Supabase yang sama. Jangan hapus antrean untuk menyembunyikan error.

## Bukti yang masih kurang

VPS/SSH belum tersedia; Nginx/systemd/TLS/restore belum diuji; kapasitas dan perilaku APK terpasang belum diverifikasi; env sumber belum dibandingkan dengan build privat; kompatibilitas sesi lama/Server Actions belum dibuktikan. **Branch siap untuk melanjutkan persiapan, belum berstatus siap cutover pukul07.00.** Backend MySQL tetap proyek tahap2 dan tidak diselesaikan dalam jendela hosting ini.
