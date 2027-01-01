> **SUDAH DILAKSANAKAN 2 Jan 2027 06.47–06.50 WIB.** Catatan hasil: `docs/migrasi-database-hostinger-2027-01-02.md`. Dokumen ini arsip runbook.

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

## B. Status persiapan (2 Jan 2027 ±06.30 WIB) & urutan malam cutover

Sudah jadi di server (tanpa mengganggu operasional):
- `~/migrasi/` berisi alat salin + `node_modules` (pg). **`sh ~/migrasi/jalankan.sh semua`** menjalankan salin data →
  rahasia Vault → file Storage sekaligus (log `~/migrasi/jalan.log`, `salin.log`, `berkas.log`). Salinan uji 2 Jan 23.22 UTC:
  157 tabel / 105.963 baris lulus, 23 rahasia Vault terenkripsi dan bisa dibaca ulang.
- `~/migrasi-supabase.txt` (pooler URI baca-saja) — hapus sesudah cutover.
- Cron Hostinger sudah terpasang (UTC, server pakai UTC): `23 * * * *` tutup-kas-otomatis, `15 19 * * *` kosongkan-sampah,
  `0 20 * * *` bersihkan-foto-absen-30-hari → `sh ~/tugas.sh <nama>`. **Belum aktif**: `tugas.sh` diam selama file
  `~/.matoer-tugas-kunci` belum ada.
- File Storage: menunggu secret key Supabase di `~/migrasi-kunci-storage.txt` (buat lewat hPanel File Manager, satu baris).

Urutan malam cutover (±1 jam), SSH dinyalakan dulu:
1. **Kunci total (±15 menit).** Tambah env `MATOER_KUNCI_TULIS=1` → redeploy. Cek: `curl -I https://www.matoer.id/login` → 503.
2. **Salin final (±4 menit):** `sh ~/migrasi/jalankan.sh semua; cat ~/migrasi/jalan.log` → data `"lulus":true`,
   rahasia `disalin` = jumlah vault, berkas `gagal: []`. Kalau tidak lulus: **berhenti, rollback (C)**.
3. **Kode & env (±15 menit).** Merge `claude/migrasi-mysql-m0-m6` → `ccr-2427af56-yvuskv` (merge, bukan rebase).
   Tambah env dari `~/env-m7.txt` (MATOER_DB, NEXT_PUBLIC_MATOER_DB, MYSQL_URL, MATOER_KUNCI_RAHASIA, MATOER_TUGAS_KUNCI,
   MATOER_BERKAS_DIR, + BREVO bila ada); **hapus** `MATOER_KUNCI_TULIS`. Push → build sampai `completed`.
4. **Aktifkan cron:** `sed -n 's/^MATOER_TUGAS_KUNCI=//p' ~/env-m7.txt > ~/.matoer-tugas-kunci; chmod 600 ~/.matoer-tugas-kunci`;
   uji `sh ~/tugas.sh tutup-kas-otomatis` → `200`.
5. **Cek penuh (±20 menit):** `./scripts/cek-produksi.sh`; login admin (email), login kasir PIN, transaksi POS uji lalu void,
   absen uji dengan foto (file muncul di `~/berkas/absensi`), dashboard omzet = angka sebelum kunci, push, Catatan Harian.
6. **Bersihkan:** `shred -u ~/migrasi-supabase.txt ~/migrasi-kunci-storage.txt ~/env-m7.txt` (sesudah MATOER_KUNCI_RAHASIA
   disimpan pemilik), matikan SSH, reset sandi DB Supabase.

## C. Rollback (±15 menit)

Kembalikan env: hapus `MATOER_DB`, `NEXT_PUBLIC_MATOER_DB`, `MATOER_KUNCI_TULIS`; redeploy commit produksi sebelum merge
(atau revert merge). Aplikasi kembali ke Supabase dengan data sampai saat kunci. **Penting:** transaksi/absen yang sempat
masuk ke MariaDB sesudah pindah **tidak** otomatis kembali ke Supabase — rollback diputuskan secepatnya (sebelum outlet buka).

## D. Catatan

- `psql-baca.mjs` memaksa sesi **READ ONLY** ke Supabase (tulis ditolak database); alamat/sandi tidak pernah dicetak.
- Callback BNI (`/api/integrasi/bni/*`) tidak lewat pengunci middleware; gateway BNI masih inbox/sandbox, tidak mengubah lunas POS.
- Bug lama produksi yang sengaja ditiru apa adanya: laporan operasional jenis "tipe" selalu error; `selesaikan_pindah_pos` selalu error.
- Tanggal gladi: 1 Jan 2027 22.39 UTC. Perbaikan alat salin: commit `f90647b`.
