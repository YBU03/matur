# Persiapan Hostinger — branch migrasi

Status: fondasi/inventaris, bukan instalasi produksi siap pakai. Produksi masih Vercel + Supabase. Branch ini tidak di-merge/deploy ke produksi selama migrasi belum lolos pemeriksaan.

## Dua tahap
1. Aplikasi Next.js dipindah ke VPS lebih dahulu, backend Supabase tetap sementara. Target siap alih hosting paling lambat **16 Desember 2026**, sebelum tenggat Vercel yang diinformasikan pemilik pada17Desember. Pastikan tanggal berakhir/pengaruh billing aktual di akun sebelum cutover.
2. Backend, data dan layanan pendukung diganti MySQL/layanan pengganti. Target kerja **awal Januari2027**, jadwal final mengikuti hasil rehearsal dan kelengkapan fungsi; jangan memutus sumber lama hanya untuk mengejar tanggal.

## Sandbox database (belum produksi)
Prasyarat Docker Engine + Compose. Jalankan dari root repo:

```sh
cp infra/hostinger/.env.example infra/hostinger/.env.local
# Isi dua password sandbox yang berbeda dan unik di file tersebut.
docker compose --env-file infra/hostinger/.env.local -f infra/hostinger/compose.mysql-sandbox.yml config --quiet
docker compose --env-file infra/hostinger/.env.local -f infra/hostinger/compose.mysql-sandbox.yml up -d
```

Database `matoer_mysql_sandbox`, pengguna `matoer_migration`, port3307 hanya loopback. Volume khusus tidak memakai data produksi. Tabel `migration_*` hanya pencatatan pekerjaan/checkpoint/rekonsiliasi; tabel bisnis belum dikonversi. Healthcheck hanya keterjangkauan server, bukan bukti skema/akun/aplikasi lulus uji. Init SQL hanya berjalan saat volume kosong; jangan menghapus volume untuk menerapkan revisi berikutnya.

Jangan mengisi file ini dengan password Supabase/produksi. Data salinan, dump, rahasia dan hasil rekonsiliasi pribadi harus di folder `private/` yang diabaikan Git, dienkripsi, dan tetap dibatasi aksesnya. Jangan unggah data pelanggan/staf ke laporan inventaris sumber.

## Persiapan VPS hosting tahap1
- Catat IP, lokasi server, aksesSSH, fingerprint host, kapasitas/billing dan penanggung jawab. Rahasia di secret manager/file server privat, tidak di chat/repo.
- Siapkan alamat uji dan SSL, Node.js sesuai lockfile/dukungan Next15, reverse proxy Nginx, proses `next start` dengan restart otomatis, firewall dan logrotasi. MySQL tidak dibuka ke internet.
- Buat build dari SHAtertentu pada runner terpisah agar build tidak memakan resource POS. Jangan menyalin `.env`, `.git`, dump atau `.next`lokal secara serampangan.
- Environment aplikasi tahap1 masih menunjuk Supabase asli **hanya setelah** lingkungan uji disiapkan aman. Default uji memakai backend uji; pengujian transaksi sintetis tidak dilakukan pada produksi.
- Tinjau URL Auth/cookie, Server Actions origin, storage privat/signedURL, RealtimeWebSocket, serviceworker/cache, printerAndroid/tablet, callback BNI/SNAP dan webhook. Domainutama tetap `matoer.id`; DNS bukan pemindahan registrasi domain.
- Rehearsal: build/start/login/readreport/upload/sample checkout pada sandbox, offlinequeue/retry/idempotency, struk, histori, hakoutlet, export. Dua hosting boleh hidup sementara tetapi jangan menciptakan dua sumber database transaksi.
- Cutover hosting pada jam sepi, aset buildlama harus tetap tersedia saat rollout. Jangan memaksa reload atau membuang antrean kasir. Pantau endpoint/error/latensi lalu simpan jalur rollbackhosting.

## Prasyarat sebelum server dipakai
Backup terenkripsi di lokasi terpisah, uji restore, HTTPS, leastprivilege, pemantauan CPU/RAM/disk/IO, notifikasi gangguan, patch terjadwal dan prosedur insiden. Konfigurasi Compose ini hanya sandbox; bukan konfigurasi server produksi terkelola.

Referensi: https://nextjs.org/docs/app/guides/self-hosting ; https://dev.mysql.com/doc/refman/8.4/en/docker-mysql-more-topics.html

## Kit hosting tahap1 (tambahan)

Template layanan ada di `app/matoer.service.example`, reverse proxy di `app/nginx.conf.example`, serta daftar environment kosong `app/runtime.env.example`. Semuanya belum diinstal di VPS. Baca `app/RUNBOOK.md` untuk gate APK, Server Actions, DNS, rehearsal dan rollback; jangan menilai siap cutover hanya dari adanya branch.

Branch dipadukan dengan perubahan produksi sampai `6a88e484641f1b489a056f2b23407c7c96dc9eff`, termasuk panel maintenance dan pemilihan foto. Tidak ada perubahan konfigurasi aplikasi produksi untuk self-hosting pada langkah ini.
