# Panduan Cutover M7 — Supabase → MariaDB Hostinger

Disiapkan 2 Januari 2027 sesudah gladi M6 lulus penuh (157 tabel, 105.963 baris, 0 beda, 0 FK yatim,
Rp211.564.100 transaksi identik). Target waktu kerja **±1 jam** di jam sepi (mis. 01.00–05.30 WIB,
sebelum absen pagi 06.30). Supabase **tidak dihapus**: tetap jadi cadangan/rollback.

## A. Nilai env (sudah disiapkan 2 Jan 2027)

- **Sudah terpasang di Hostinger sejak 13 Des, JANGAN diubah/dihapus:** `PIN_PEPPER`, `VAPID_PRIVATE_KEY`,
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `PUSH_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (rollback),
  `NODE_OPTIONS`, `NEXT_TELEMETRY_DISABLED`. (Cadangan nilainya juga ada di Supabase Vault: `pin_pepper`, `vapid_private_key`, `push_secret`.)
- **Env baru ada di file privat `~/env-m7.txt` di server Hostinger** (chmod 600, di luar `public_html`; lihat lewat
  hPanel → File Manager): `MATOER_DB`, `NEXT_PUBLIC_MATOER_DB`, `MYSQL_URL` (berisi **sandi DB baru**, sandi lama sudah
  ditolak), `MATOER_KUNCI_RAHASIA`, `MATOER_TUGAS_KUNCI`, `MATOER_BERKAS_DIR` (folder `~/berkas` sudah dibuat).
  Salin `MATOER_KUNCI_RAHASIA` ke tempat aman (hilang = rahasia PIN outlet di database baru tidak terbaca). Hapus file sesudah cutover.
- **Masih perlu dari pemilik:** `BREVO_API_KEY` + `EMAIL_PENGIRIM` (akun Brevo) bila email dipakai;
  secret key Supabase (Settings → API Keys) untuk salin file Storage; Session pooler URI Supabase (baca-saja) untuk salin data.

Ubah env lewat **hPanel → Website → Node.js → Environment variables** (tambah satu-satu). Jangan pakai operasi
"replace" API: nilai lama tersembunyi dan akan ikut terhapus. Kredensial DB untuk skrip (`~/migrasi/my.cnf`) dibuat dari `MYSQL_URL`.

## B. Urutan malam cutover

Semua perintah di server Hostinger (aktifkan SSH di hPanel, matikan lagi sesudahnya), folder `~/migrasi`
berisi `scripts/` + `database/` dari branch ini dan `npm install pg@8.16.3 pg-copy-streams@7.0.0`.

1. **Kunci total (±15 menit).** Tambah env `MATOER_KUNCI_TULIS=1` → redeploy. Semua halaman jadi layar
   "Sedang pindah server" (503), semua POST/API/cron ditolak. Cek: `curl -I https://www.matoer.id/login` → 503.
   Tunggu 1–2 menit agar request yang sedang berjalan selesai.
2. **Kredensial sementara.** `~/migrasi-supabase.txt` (pooler URI, chmod 600), `~/migrasi/my.cnf`
   (`[client] user/password/host=127.0.0.1`, chmod 600), `~/migrasi-kunci-storage.txt` (secret key, chmod 600).
3. **Salin data final (±3 menit):**
   ```bash
   cd ~/migrasi
   PG_CMD="node $HOME/migrasi/scripts/migration/psql-baca.mjs" \
   MY_CMD="mariadb --defaults-file=$HOME/migrasi/my.cnf --default-character-set=utf8mb4 u382922861_matoer" \
   node scripts/migration/salin-data.mjs > salin.log 2>&1; tail -1 salin.log
   ```
   Harus berakhir `"lulus":true`. Kalau tidak: **berhenti, rollback (C)**.
4. **Rahasia Vault (detik):** `MATOER_KUNCI_RAHASIA` sama dengan yang akan dipasang di env:
   `PG_CMD=… MY_CMD=… MATOER_KUNCI_RAHASIA='…' node scripts/migration/salin-rahasia.mjs` → `disalin` = jumlah vault.
5. **File Storage (±2 menit, 210 file ±35 MB per 2 Jan):**
   `PG_CMD=… MY_CMD=… SUPABASE_URL=https://qocejvxjfrmlpnejtcwh.supabase.co KUNCI_FILE=~/migrasi-kunci-storage.txt MATOER_BERKAS_DIR=/home/u382922861/berkas node scripts/migration/salin-berkas.mjs`
   → `gagal: []`, `metadata` = total (daftar file `storage__objects` ikut terisi; dipakai retensi foto absen & cek bukti).
   Bisa dijalankan lebih awal (idempoten, hanya file baru yang diunduh); jalankan sekali lagi sesudah langkah 3.
6. **Kode & env (±15 menit).** Merge branch `claude/migrasi-mysql-m0-m6` ke `ccr-2427af56-yvuskv` (merge, bukan rebase).
   Set env: `MATOER_DB=mysql`, `NEXT_PUBLIC_MATOER_DB=mysql` (dipakai saat build), `MYSQL_URL`, `MATOER_KUNCI_RAHASIA`,
   `MATOER_TUGAS_KUNCI`, `MATOER_BERKAS_DIR`, `BREVO_API_KEY`, `EMAIL_PENGIRIM`; **hapus** `MATOER_KUNCI_TULIS`. Push → build.
   Pantau `hosting_get-deployment` sampai commit terbaru `completed`.
7. **Cron Hostinger** (hPanel → Advanced → Cron Jobs), semua `curl -s -X POST -H "x-tugas-kunci: <MATOER_TUGAS_KUNCI>" https://www.matoer.id/api/tugas/<nama>`:
   - `tutup-kas-otomatis`: menit 23 tiap jam (`23 * * * *`)
   - `kosongkan-sampah`: `15 19 * * *` (UTC) = 02.15 WIB
   - `bersihkan-foto-absen-30-hari`: `0 20 * * *` (UTC) = 03.00 WIB
   Cron Supabase lama biarkan; database lama tidak dipakai lagi oleh aplikasi.
8. **Cek penuh (±20 menit):** `./scripts/cek-produksi.sh`; login admin (email), login kasir PIN, transaksi POS uji
   lalu void, absen uji dengan foto (file muncul di `MATOER_BERKAS_DIR/absensi`), dashboard omzet = angka sebelum kunci,
   push, laporan Catatan Harian satu hari. Hapus transaksi/absen uji lewat fitur aplikasi (tong sampah).
9. **Bersihkan:** `shred -u ~/migrasi-supabase.txt ~/migrasi/my.cnf ~/migrasi-kunci-storage.txt`, matikan SSH,
   sarankan pemilik reset sandi DB Supabase.

## C. Rollback (±15 menit)

Kembalikan env: hapus `MATOER_DB`, `NEXT_PUBLIC_MATOER_DB`, `MATOER_KUNCI_TULIS`; redeploy commit produksi sebelum merge
(atau revert merge). Aplikasi kembali ke Supabase dengan data sampai saat kunci. **Penting:** transaksi/absen yang sempat
masuk ke MariaDB sesudah pindah **tidak** otomatis kembali ke Supabase — rollback diputuskan secepatnya (sebelum outlet buka).

## D. Catatan

- `psql-baca.mjs` memaksa sesi **READ ONLY** ke Supabase (tulis ditolak database); alamat/sandi tidak pernah dicetak.
- Callback BNI (`/api/integrasi/bni/*`) tidak lewat pengunci middleware; gateway BNI masih inbox/sandbox, tidak mengubah lunas POS.
- Bug lama produksi yang sengaja ditiru apa adanya: laporan operasional jenis "tipe" selalu error; `selesaikan_pindah_pos` selalu error.
- Tanggal gladi: 1 Jan 2027 22.39 UTC. Perbaikan alat salin: commit `f90647b`.
