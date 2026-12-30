# Migrasi hosting aplikasi: Vercel → Hostinger (12–13 Desember 2026)

Status: **aplikasi produksi sudah dilayani Hostinger sejak 13 Des 2026 ±02.55 WIB.**
Database, Auth, Storage, Edge Functions, pg_cron, Realtime **tetap di Supabase** (project `qocejvxjfrmlpnejtcwh`). Tahap 2 (Supabase) belum dikerjakan.

## Ringkasan arsitektur sekarang

| Bagian | Lokasi |
|---|---|
| Aplikasi Next.js (matoer.id, www.matoer.id) | Hostinger Web App Hosting, akun `u382922861`, website `matoer.id` (Node.js 22, Next.js standalone) |
| Deploy | Hostinger Git auto-deploy dari GitHub `YBU03/matur` branch `ccr-2427af56-yvuskv` (setiap push otomatis build ±6 menit) |
| DNS | Hostinger (`apollo/athena.dns-parking.com`) |
| Database/Auth/Storage/cron/Edge | Supabase (tidak berubah) |
| Cadangan | Vercel project `matoer` tetap ada sampai masa langganan habis (17 Des) — hanya untuk rollback |

## DNS (zona matoer.id di Hostinger)

Produksi (Hostinger):
- `@` ALIAS → `matoer.id.cdn.hstgr.net.` (TTL 300)
- `www` CNAME → `www.matoer.id.cdn.hstgr.net.` (TTL 300)

**Rollback ke Vercel** (selama Vercel masih aktif): hapus ALIAS `@` dan CNAME `www`, lalu
- `@` A → `216.198.79.1`
- `www` CNAME → `matoer.id.`

Record email (MX, SPF, DKIM `hostingermail-*`, DMARC, autodiscover/autoconfig) dan `ftp` **jangan diubah**.

⚠️ Pelajaran 12 Des 21.02 WIB: **membuat/menambah website di Hostinger otomatis mengubah DNS** domain itu ke Hostinger. Saat itu situs masih kosong sehingga POS tidak bisa dibuka ±15 menit sampai DNS dikembalikan. Setiap kali membuat situs/domain baru di Hostinger, cek ulang zona DNS sesudahnya.

## Variabel lingkungan aplikasi (Hostinger → website → Node.js → Environment)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `PUSH_SECRET`, `PIN_PEPPER`, `VAPID_PRIVATE_KEY`, `NODE_OPTIONS=--max-old-space-size=2048`, `NEXT_TELEMETRY_DISABLED=1`.

- Nilai rahasia **tidak** di Git. Sumber resmi sekarang Supabase Vault: `pin_pepper`, `vapid_private_key`, `push_secret`.
- `PIN_PEPPER` **wajib sama persis** dengan yang lama; berbeda = semua login PIN gagal.
- Penggantian env di Hostinger adalah *full replace* (variabel yang tidak dikirim terhapus). `NEXT_PUBLIC_*` perlu build ulang.
- PIN_PEPPER/VAPID_PRIVATE_KEY disalin dari Vercel (tipe Sensitive, tidak bisa dibaca) ke Vault memakai route sementara bertoken sekali pakai (commit `7b6d425`), lalu route + fungsi `simpan_rahasia_migrasi` + tabel token dihapus (commit `5232409`, migrasi `20261212193411`).

## Perubahan database terkait

- `20261212194847_push_url_domain_utama.sql`: `kirim_pengingat_shift()` & `kirim_notif_stok()` memanggil `https://www.matoer.id/api/push/kirim` (sebelumnya `matoer.vercel.app`). Berlaku di host mana pun selama domain utama aktif.

## Cara deploy sekarang

1. Commit + push ke `ccr-2427af56-yvuskv` → Hostinger auto-build (±6 menit).
2. Pantau lewat Hostinger MCP: `hosting_get-deployment` domain `matoer.id` sampai `state: completed` (gagal → log + analisis).
3. Verifikasi commit pada build terakhir = SHA terbaru dan `https://www.matoer.id/login` 200.
4. Push yang sama juga masih memicu build di Vercel (cadangan) — tidak memengaruhi produksi selama DNS ke Hostinger.

Catatan build: Next.js 15 build di Hostinger memakai ±2,6 GB RAM puncak; `NODE_OPTIONS` di atas mencegah kehabisan memori. Setiap build menjalankan `npm install` (±2 menit) + `next build` (±3,5 menit).

## Situs sementara

`just-lightseagreen-newt-21.hostingersite.com` dibuat untuk uji coba, lalu **dihapus 13 Des** setelah produksi stabil.

## Hasil verifikasi (13 Des 02.50–03.00 WIB)

- `matoer.id` & `www.matoer.id`: `/login`, `/pos` 200 dari server Hostinger (`server: hcdn`), HTTPS valid.
- `/api/push/kirim` POST tanpa secret → 401 (benar), `/api/integrasi/bni/public-key` 200.
- Pemilik: login admin & POS dari HP aman; transaksi Outlet Demo Rp75.000 masuk 02.54 WIB.

## Belum dikerjakan / berikutnya

- Pantau transaksi outlet pagi pertama setelah pindah.
- Vercel dibiarkan sampai 17 Des sebagai rollback; setelah itu rollback hanya ke Hostinger.
- Tahap 2: Supabase (Pro berakhir akhir Desember). Opsi: turun ke Free (data ±84 MB muat) atau pindah bertahap/self-host — perlu diskusi & "gas" terpisah. Jangan membuat dua database penulis sekaligus.

## Hemat permintaan Supabase (13 Des 2026)

Log 24 jam: ±42 ribu permintaan API/hari; ±11.900 di antaranya tanda tangan foto profil (17 foto) dan ±7.000 masing-masing baca `pengguna`/`penugasan`.

- `src/lib/tautan-foto.ts`: tanda tangan foto dibuat sekaligus (`createSignedUrls`) dan dipakai ulang dari memori server selama tautan masih >15 menit berlaku (tautan 1 jam). Dipakai `statusPos` (pos-tim), yang juga di-`cache()` per request sehingga layout+halaman POS cukup satu RPC `status_pos_tim`.
- `src/lib/sesi-cache.ts`: `getSession` menyimpan profil+penugasan per pengguna 30 detik di memori server. Hak akses data tetap diperiksa RLS di setiap query; cache hanya untuk menu/tampilan. Aksi yang mengubah pengguna/penugasan/profil/master memanggil `lupakanSesi()`; perubahan lewat jalur lain terlihat maksimal 30 detik.
- Cache memori ini bergantung pada server Node yang terus hidup (Hostinger). Di serverless (Vercel) cache hanya mengurangi sebagian, tetap aman.

## Perbaikan alamat internal 0.0.0.0:3000 (13 Des 2026)
Di Hostinger, `req.url` pada route handler berisi alamat internal (`https://0.0.0.0:3000`). Akibatnya:
- `/masuk`, `/kasir/masuk`, `/karyawan/masuk` mengalihkan browser ke `0.0.0.0:3000/...` (ERR_CONNECTION_REFUSED);
- `/api/pos/transaksi` menolak checkout POS ("Permintaan lintas situs ditolak") karena Origin dibandingkan dengan alamat internal.
Perbaikan: `src/lib/url-publik.ts` — `alihkan(path)` (Location relatif) dan `asalSama(req)` (`sec-fetch-site`/host publik).
Aturan: **jangan membentuk URL absolut dari `req.url`/`request.url`** di kode server.
