# Panduan Cutover M7 — Supabase → MariaDB Hostinger

Disiapkan 2 Januari 2027 sesudah gladi M6 lulus penuh (157 tabel, 105.963 baris, 0 beda, 0 FK yatim,
Rp211.564.100 transaksi identik). Target waktu kerja **±1 jam** di jam sepi (mis. 01.00–05.30 WIB,
sebelum absen pagi 06.30). Supabase **tidak dihapus**: tetap jadi cadangan/rollback.

## A. Siapkan sebelum malam cutover (tanpa mengganggu operasional)

| Nilai | Dari mana | Catatan |
|---|---|---|
| `PIN_PEPPER` | env Hostinger yang sekarang / catatan pemilik | **Harus sama persis**. Kalau beda, semua PIN kasir gagal. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SECRET` | env sekarang | Notifikasi push. |
| `BREVO_API_KEY`, `EMAIL_PENGIRIM` | akun Brevo | Email (reset sandi, dll). |
| `MATOER_KUNCI_RAHASIA` | buat baru: `openssl rand -base64 32` | Kunci enkripsi pengganti Vault. **Simpan**: hilang = rahasia tak terbaca. |
| `MATOER_TUGAS_KUNCI` | buat baru: `openssl rand -hex 32` | Kunci cron `/api/tugas/*`. |
| `MYSQL_URL` | `mysql://u382922861_matoer:<sandi-baru>@127.0.0.1:3306/u382922861_matoer` | **Ganti sandi DB Hostinger dulu** (sandi lama pernah terlihat). |
| `MATOER_BERKAS_DIR` | `/home/u382922861/berkas` | Folder file (foto absen, bukti, dokumen). Di luar `public_html`. |
| Secret key Supabase | Supabase → Settings → API Keys → secret key | Hanya untuk salin file Storage; ditaruh di file sementara, dihapus sesudahnya. |
| Session pooler URI Supabase | Supabase → Connect → Session pooler | Untuk salin data (baca-saja). Sandi ter-URL-encode (`#` → `%23`). |

Env `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` **jangan dihapus** (dipakai rollback).
Ubah env lewat **hPanel → Website → Node.js → Environment variables** (tambah/ubah satu-satu). Jangan pakai
operasi "replace" API, karena nilai lama tersembunyi dan akan ikut terhapus.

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
