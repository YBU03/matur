# Pindah database Supabase → MariaDB Hostinger (M7, 2 Januari 2027)

**Status: SELESAI.** Sejak **2 Jan 2027 06.50 WIB** seluruh aplikasi matoer.id memakai MariaDB Hostinger
`u382922861_matoer` (MariaDB 12.3, `127.0.0.1:3306`). Supabase (`qocejvxjfrmlpnejtcwh`) **tidak dihapus**, tetapi
tidak lagi ditulis aplikasi; isinya adalah arsip per 06.47 WIB.

Latar belakang tahap M0–M6: `docs/migrasi-mysql-tahap-m0-m6-2026-12-30.md`. Runbook yang dipakai: `docs/panduan-cutover-m7.md`.

## Jalannya cutover

| Waktu WIB | Langkah |
|---|---|
| 06.35 | Cek pola transaksi pagi: jam 06–07 nyaris kosong, ramai mulai jam 9. Keputusan pemilik: maintenance sampai paling lambat 07.45. |
| 06.40 | Env baru + `MATOER_KUNCI_TULIS=1` dipasang, commit `2047f70` di-push. Selama build, aplikasi lama tetap jalan. |
| 06.47 | Build aktif → layar **"Sedang maintenance pindah server"** (berisi petunjuk mencatat transaksi & absen manual), semua API 503. |
| 06.47–06.50 | `jalankan.sh semua`: data 157 tabel/105.970 baris `lulus:true` (0 beda, 0 FK yatim), 23 rahasia Vault → `rahasia_app`, 211 file + metadata. |
| 06.50 | `MATOER_KUNCI_TULIS` dihapus (dibaca saat runtime → cukup restart, tanpa build). Aplikasi aktif di MariaDB. |

Total aplikasi terkunci: **±3 menit**. Tidak ada transaksi pada jendela itu.

## Verifikasi

- Transaksi 4.765, total Rp211.564.100 — identik Supabase vs MariaDB; 87 akun; absensi terakhir sama.
- `scripts/cek-produksi.sh` 10/10 OK; login password salah → pesan normal dari MariaDB.
- Pemilik menguji: login admin, login POS outlet, transaksi — berhasil.
- Tugas terjadwal `/api/tugas/tutup-kas-otomatis` dengan kunci → 200; tanpa kunci → 401.
- Tidak ada baris baru di Supabase setelah 06.47.

## Konfigurasi produksi sekarang

- **Env Hostinger** (hPanel → Node.js → Environment; API `replace` = ganti total, selalu kirim semua kunci):
  `MATOER_DB=mysql`, `NEXT_PUBLIC_MATOER_DB=mysql` (build-time), `MYSQL_URL`, `MATOER_KUNCI_RAHASIA` (kunci AES tabel
  `rahasia_app`), `MATOER_TUGAS_KUNCI`, `MATOER_BERKAS_DIR=/home/u382922861/berkas`, ditambah kunci lama
  (`NEXT_PUBLIC_SUPABASE_*`, `PIN_PEPPER`, `VAPID_*`, `PUSH_SECRET`, `NODE_OPTIONS`, `NEXT_TELEMETRY_DISABLED`).
  Cadangan nilai env baru ada di server `~/.matoer-env-cadangan` (chmod 600, di luar public_html). **Jangan pernah ke Git/chat.**
  Bila `MATOER_KUNCI_RAHASIA` hilang, rahasia di `rahasia_app` (PIN pepper, VAPID, push, BNI) tidak bisa dibuka.
- **Rahasia**: tabel `rahasia_app` (AES-256-GCM) menggantikan Supabase Vault.
- **File**: disk `~/berkas/<bucket>/<path>` + metadata `storage__objects`, dilayani `/api/berkas/*`.
- **Realtime**: `src/lib/mysql/siaran.ts` (SSE `/api/siaran`), topik sama `t:<tabel>[:…]`.
- **Tugas terjadwal**: cron Hostinger memanggil `~/tugas.sh <nama>` → `POST /api/tugas/<nama>` dengan header `x-tugas-kunci`
  (`tutup-kas-otomatis` `23 * * * *`, `kosongkan-sampah` `15 19 * * *`, `bersihkan-foto-absen-30-hari` `0 20 * * *`,
  `pengingat-shift` `*/10 * * * *`, `notif-stok` `7 * * * *`, UTC). Dua terakhir ditambahkan 2 Jan 2027 17.00 WIB
  (`src/lib/mysql/notif-terjadwal.ts`, port `kirim_pengingat_shift`/`kirim_notif_stok`; push langsung lewat `src/lib/push-kirim.ts`).
  Semua jadwal pg_cron Supabase dinonaktifkan (`cron.alter_job … active := false`, bisa dibalik); penanda terkirim
  (7 pengingat, 45 stok) disalin ke MariaDB agar tidak ada notifikasi ganda.
- **BNI**: route `/api/integrasi/bni/*` diproses lokal (`bniLokal`), tidak lagi lewat Edge Supabase. Panel uji SNAP sandbox
  belum tersedia di server baru (menampilkan pesan).
- **Akses DB untuk pemeliharaan**: SSH Hostinger (nyalakan seperlunya, matikan lagi) + klien `mysql` dengan file
  `--defaults-extra-file` sementara. Supabase MCP **tidak** lagi mencerminkan data produksi.

## Kode & tempat penting

- Adaptor: `src/lib/mysql/*` (klien pengganti supabase-js, `auth.ts`, `rpc/index.ts` 217 RPC, `akses.ts` pengganti RLS).
- Skema: `database/mysql/schema/001…007` + `auth/`. Perubahan skema baru = file SQL MariaDB baru di sana dan diterapkan via SSH;
  `supabase/migrations/` kini hanya riwayat.
- Alat migrasi (tidak dipakai lagi kecuali rollback/arsip): `scripts/migration/*`, salinan di server `~/migrasi/`.
- Pengunci darurat: env `MATOER_KUNCI_TULIS=1` + restart → seluruh aplikasi 503 "maintenance" (callback BNI dikecualikan).

## Rollback (bila terpaksa)

Hapus `MATOER_DB`, `NEXT_PUBLIC_MATOER_DB` dari env lalu build ulang (±8 menit) → kembali ke Supabase. **Data yang ditulis
ke MariaDB setelah 06.50 tidak ikut kembali** dan harus dimasukkan ulang. Makin lama berjalan, rollback makin mahal.

## Pembersihan

- [x] Dihapus (shred) dari server: URI DB Supabase, kunci rahasia Supabase, `env-m7.txt`; `node_modules`/log migrasi.
- [x] SSH dimatikan.
- [x] 2 Jan 2027 ±07.45 WIB: 20 alamat gambar yang masih menunjuk Supabase Storage (18 `menu.foto_url`, 2 `outlet.qris_url` Kominot/UHB) diubah ke `/api/berkas/publik/<bucket>/<path>` di MariaDB; file sudah ada di `~/berkas`, 20/20 tampil 200. Sisa `supabase.co` hanya di riwayat `log_aktivitas` (dibiarkan sebagai sejarah). Setelah ini aplikasi tidak bergantung pada Supabase sama sekali.
- [x] Vercel project `matoer`: build otomatis dimatikan (`commandForIgnoringBuildStep: exit 0`) dan seluruh deployment
  dikunci Vercel Authentication (`matur-alpha.vercel.app` tidak bisa dipakai). **Pemilik** tinggal klik Delete Project di dashboard Vercel.
- [ ] **Pemilik**: cabut kunci rahasia Supabase (`sb_secret_…`) dan reset password database Supabase.
- [ ] Opsional: `BREVO_API_KEY`/`EMAIL_PENGIRIM` belum diisi di Hostinger (hanya bila fitur email dipakai).
- [ ] Setelah beberapa hari stabil: putuskan turun paket/berhenti langganan Supabase (data tetap tersimpan sebagai arsip
  sampai diputuskan; jangan hapus tanpa persetujuan).
