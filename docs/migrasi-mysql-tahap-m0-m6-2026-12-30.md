# Migrasi Supabase → MySQL Hostinger: posisi tahap per 30 Desember 2026

Branch kerja: `claude/migrasi-mysql-m0-m6` (dari `codex/migrasi-hostinger-mysql` + merge produksi `ccr-2427af56-yvuskv`).
**Produksi tidak disentuh.** Database produksi hanya dibaca (SELECT lewat MCP). Tidak ada migrasi, data dump atau kredensial di Git.
Supabase tetap database utama; **M7 (pindah sungguhan) belum dilakukan**.

## Ringkasan jujur

| Tahap | Isi | Status |
|---|---|---|
| M0 Fondasi | Salinan skema lokal = produksi, sandbox MySQL 8.4, keputusan tipe, DDL semua tabel | **Selesai** (dengan catatan 28 fungsi, lihat bawah) |
| M1 Identitas & akses | Pengganti Supabase Auth + RLS di service backend | Belum mulai. Baru dipetakan: 69 fungsi |
| M2 Inti transaksi POS | Port RPC POS/kas/promo | **Contoh pertama lulus**: `omzet_hari_ini`. 201 fungsi tersisa |
| M3 Stok & gudang | Port RPC stok/resep/gudang | Belum mulai. 105 fungsi |
| M4 Akunting & laporan | Port RPC laporan/rekap | Belum mulai. 46 fungsi (121 KB, paling rumit per fungsi) |
| M5 HRD, notifikasi, lain-lain | Port RPC sisa, trigger, siaran realtime, file storage | Belum mulai. 109 fungsi |
| M6 Gladi salin data | Alat salin bertahap + rekonsiliasi | **Alat selesai dan lulus pada data sintetis.** Gladi dengan data produksi asli terblokir (lihat bawah) |
| M7 Cutover | Pindah sungguhan | Tidak dikerjakan (sesuai arahan) |

Artinya: fondasi dan "jalur pipa" data sudah terbukti. Pekerjaan terbesar, yaitu menulis ulang **±530 fungsi database** (sekitar 716 KB kode) ke service backend atau SQL MySQL dengan angka identik, masih di depan.

## M0: yang dikerjakan

1. **Salinan lokal PostgreSQL 17 = produksi.** Database lokal Supabase dibangun dari 222 migrasi repo dalam urutan riwayat produksi, ditambah `database/postgres-baseline/001_objek_di_luar_migrasi.sql`. Isinya objek yang dibuat langsung di produksi tanpa file migrasi: `penjualan_manual`, `produk_keluar`, `perusahaan.rumus_hpp`, dan kolom-kolom `pos_perangkat`.
   - Sidik kolom 156 tabel: **sama dengan produksi**.
   - Sidik fungsi: **508 dari 536 identik**. Sebanyak **28 fungsi** di produksi lebih baru daripada yang dihasilkan file migrasi repo, karena ada patch produksi tanpa file migrasi atau patch yang pagarnya menolak di lokal. Contohnya `buat_transaksi`, `promo_internal.pesan/pakai/simpan/mitra`, `persediaan_bulanan`, `proyeksi_laporan`, `pantau_pos`, `rekap_setoran`, `tutup_kas_otomatis`, `masuk_pos_tablet`, `siar_perubahan`, dan `daftar_barang_aksi`. Daftar lengkap ada di bagian bawah.
   - Saat porting, fungsi-fungsi ini **wajib diambil dari produksi**, bukan dari file repo. Satu sudah diambil: `002_omzet_hari_ini_produksi.sql`.
2. **Katalog lengkap**: `database/mysql/reports/katalog-postgres.json` berisi 156 tabel dan 1.461 kolom, lengkap dengan constraint, indeks dan enum.
3. **Keputusan tipe** (24 tipe yang sebelumnya "BELUM DIPUTUSKAN"):
   - `uuid` → `CHAR(36) ascii_bin`
   - `timestamptz` → `DATETIME(6)` disimpan UTC (sesi MySQL `+00:00`)
   - `jsonb` → `JSON`, dan array → `JSON array`
   - `numeric(p,s)` → `DECIMAL(p,s)`; `numeric` tanpa presisi → `DECIMAL(38,10)`
   - enum (`mode_data`, `peran`, …) → `ENUM`
   - teks yang terindeks → `VARCHAR(255)`, teks lain → `LONGTEXT`
   - skema non-public → awalan `skema__tabel`
4. **Generator DDL** `scripts/migration/generate-mysql-ddl.mjs` menghasilkan `database/mysql/schema/001_tables.sql` dan `002_foreign_keys.sql`. Hasilnya termuat **tanpa error** di MySQL 8.4: **156 tabel, 272 FK, 142 CHECK**.
5. **Catatan konversi** `reports/ddl-catatan.md` berisi 361 butir, supaya tidak ada yang hilang diam-diam:
   - 156 tabel memakai RLS. Otorisasinya harus pindah ke service (M1).
   - 54 CHECK rumit dan 34 default fungsi (mis. `tgl_op(now())`) pindah ke validasi service.
   - 11 indeks unik parsial/fungsional harus dijaga service dengan lock.
   - 22 FK ke `auth.users` dan 8 FK ke `vault` (rahasia pindah ke secret store, bukan tabel).
   - 35 kolom teks terindeks dibatasi 255 karakter. Panjang datanya perlu dicek pada gladi data asli.
   - 28 kolom `numeric` tanpa presisi.
6. Tes unit generator: `node --test scripts/migration/test/*.test.mjs`, 9 lulus.

## M6: alat salin data dan gladi

`scripts/migration/salin-data.mjs`:
- Ekspor per tabel memakai `COPY` dalam potongan (keyset per primary key, default 5.000 baris).
- Muat memakai `LOAD DATA LOCAL INFILE … REPLACE`, sehingga **idempoten**: dijalankan ulang hasilnya sama, dan potongan yang gagal bisa diulang.
- Checkpoint dan hasil disimpan di tabel `migration_run` / `migration_checkpoint` / `migration_reconciliation`.
- **Rekonsiliasi**:
  - membandingkan **setiap sel** per primary key dengan normalisasi tipe (JSON, desimal, waktu UTC mikrodetik);
  - mencocokkan jumlah baris dan jumlah total semua kolom rupiah (`bigint`);
  - memeriksa FK yatim;
  - mendeteksi angka JSON yang presisinya berisiko hilang (MySQL menyimpan angka JSON sebagai double).

Hasil gladi pada data **sintetis** (`database/mysql/test/seed-sintetis.sql`):
- **Isi data:** 2 outlet, 800 transaksi, item, pembayaran, mutasi stok pecahan, biaya, laporan bulanan berisi JSON desimal dan array, teks dengan emoji dan kutip lengkung, NULL, baris terhapus, serta waktu sekitar tutup buku.
- **Percobaan pertama menemukan bug nyata:** emoji dan tanda kutip lengkung rusak karena koneksi klien MySQL tidak memakai `utf8mb4`. Sudah diperbaiki: koneksi wajib `--default-character-set=utf8mb4`.
- **Setelah perbaikan:** 156 tabel, 2.872 baris, **0 sel berbeda, total rupiah sama, 0 FK yatim, 0 risiko presisi JSON**. Dijalankan ulang (uji idempoten) hasilnya tetap lulus. Salin ulang sebagian (`--hanya transaksi,outlet`) setelah data bertambah juga lulus.
- Waktu: ±2,5 menit untuk 156 tabel di sandbox. Ini didominasi overhead per tabel, bukan ukuran data. Untuk produksi (74 MB) perkiraannya 10–20 menit dan wajib diukur di gladi asli.

## M2 contoh: `omzet_hari_ini`

- **Port MySQL:** `database/mysql/rpc/omzet_hari_ini.sql`. Query berparameter yang dijalankan service. Tutup buku 03.00 WIB dihitung dengan offset tetap UTC+7.
- **Pembanding:** `scripts/migration/banding-rpc.mjs` menjalankan versi PostgreSQL (**definisi produksi**) dan port MySQL pada data dan waktu "sekarang" yang sama.
- **Hasil:** **6/6 skenario identik**: semua outlet dan per outlet, mode asli dan simulasi. Termasuk transaksi tepat di detik awal hari operasional (masuk hari ini) dan 1 mikrodetik sebelumnya (masuk kemarin), void dan dihapus tidak dihitung, serta pembanding "kemarin jam yang sama".
- **Temuan:** urutan outlet yang omzetnya seri tidak ditentukan oleh fungsi aslinya. Port MySQL kini memakai pemutus seri `outlet_id` supaya tampilannya stabil.

## Blokir dan hal yang perlu keputusan pemilik

1. **Gladi dengan data produksi asli (inti M6) belum bisa.** Container kerja ini tidak punya koneksi langsung ke database produksi, dan memang tidak boleh memakai kunci service-role. Pilihan:
   - (a) Pemilik membuat **dump read-only** dari Dashboard Supabase (Database → Backups, unduh), lalu menaruhnya di folder privat terenkripsi untuk dipulihkan ke salinan lokal. Gladi kemudian memakai alat yang sama.
   - (b) Gladi dijalankan di **VPS Hostinger** yang boleh terhubung ke Supabase dengan pengguna database **khusus baca** yang dibuat pemilik.
2. **Tempat MySQL**: shared hosting Hostinger (MySQL bawaan) atau VPS. Fungsi berat, realtime dan job terjadwal lebih aman di VPS. Belum diputuskan.
3. **Supabase Pro berakhir akhir Desember.** Migrasi belum siap dipakai, jadi **Supabase harus tetap berjalan** setidaknya beberapa bulan. Mohon putuskan apakah Pro diperpanjang atau turun ke Free setelah cek pemakaian Egress (screenshot belum dikirim). Turun ke Free berisiko jeda atau pembatasan bila kuota terlewati.

## Jadwal realistis (perkiraan, bisa berubah setelah gladi data asli)

| Tahap | Perkiraan |
|---|---|
| M1 Auth pengganti + otorisasi service + uji negatif lintas outlet | 1–2 minggu |
| M2 POS/kas/promo (201 fungsi, termasuk `buat_transaksi`) + uji pembanding | 3–4 minggu |
| M3 Stok & gudang | 2 minggu |
| M4 Akunting & laporan | 2–3 minggu |
| M5 HRD, notifikasi, realtime, file storage | 2 minggu |
| M6 Gladi data asli berulang + uji beban | 1 minggu |
| M7 Cutover (jam sepi, mode maintenance, rollback siap) | 1 malam + pemantauan 1 minggu |

Total sekitar **3–4 bulan** kerja bertahap tanpa mengganggu operasional.

## Cara menjalankan ulang (sandbox lokal)

```bash
npx supabase@latest start -x realtime,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
# terapkan migrasi repo sesuai urutan produksi + database/postgres-baseline/*.sql
docker run -d --name matoer-mysql -e MYSQL_ROOT_PASSWORD=sandbox-lokal -e MYSQL_DATABASE=matoer \
  -p 127.0.0.1:3307:3306 mysql:8.4 --default-time-zone=+00:00 --local-infile=1
node scripts/migration/generate-mysql-ddl.mjs     # DDL
# muat database/mysql/schema/001_tables.sql lalu 002_foreign_keys.sql (klien utf8mb4)
node scripts/migration/salin-data.mjs             # salin + rekonsiliasi → reports/gladi-m6.json
node scripts/migration/banding-rpc.mjs            # pembanding omzet_hari_ini
```

## 28 fungsi yang versi produksinya lebih baru dari file repo

`matur_internal.buat_transaksi`, `promo_internal.mitra`, `promo_internal.pakai`, `promo_internal.pesan`, `promo_internal.simpan`, `ajukan_izin`, `ajukan_progres`, `buat_pengguna`, `catat_produk_keluar`, `daftar_akun`, `daftar_barang_aksi`, `hapus_data_simulasi`, `hapus_laporan_internal`, `hapus_produk_keluar`, `isi_data_simulasi`, `isi_nama_manual`, `isi_nama_titipan`, `masuk_pos_tablet`, `omzet_hari_ini` (sudah diambil), `pantau_pos`, `persediaan_bulanan`, `proyeksi_laporan`, `rekap_setoran`, `rekap_titipan`, `siar_perubahan`, `transfer_stok_outlet`, `tutup_kas_otomatis`, `qris_demo_internal.pos`.

## Progres M1 & M2 (30 Des 2026, lanjutan)

Semua di branch `claude/migrasi-mysql-m0-m6`, hanya sandbox lokal; produksi & Supabase tidak disentuh (produksi hanya dibaca untuk mengambil definisi fungsi terbaru).

**M1 — Akses & login**
- [x] 196/196 kebijakan RLS diterjemahkan; uji 19 pengguna × 262 bagian kebijakan = 4.978 perbandingan, 0 beda.
- [x] Auth pengganti: login email & PIN (hash bcrypt lama tetap berlaku), sesi, ganti password, OTP, batas percobaan — 9 tes lolos.
- [x] `profil_kurang` diport + diuji 18 akun.
- [x] 30/30 RPC kelola pengguna/PIN/profil/akses POS (`buat_pengguna`, `setujui_pengguna`, `atur_pin`, `masuk_pos_outlet`, …) diport + uji pembanding.
- [ ] Pengiriman OTP email (Brevo) & sambungan ke aplikasi.

**M2 — POS & penjualan**
- [x] `omzet_hari_ini` (19 pengguna × 3 outlet × 2 mode) dan `ringkasan_penjualan` (19 × 3 × 3 rentang) identik.
- [x] `buat_transaksi` jalur tablet outlet (checkout sehari-hari): 5 skenario sukses (tunai+kembalian, varian/Extra Shot ×2, split tunai+QRIS, harga ojol, diskon) dan 9 skenario galat identik dengan PostgreSQL — transaksi, item, pembayaran, potong stok, mutasi stok, log; hash payload retry identik.
- [x] Pengganti `pg_advisory_xact_lock` (`kunci_aplikasi`).
- [x] Sinkron offline ke kas yang sudah ditutup (sebelum jam tutup → kas lama, sesudahnya → kas harian baru) + uji pembanding.
- [x] Buka/tutup kas, alur shift, void/hapus/pulihkan/koreksi, `pantau_pos`, `rekap_setoran`, `kas_tertinggal`, gaji, proyek, panel POS.
- [x] Promo: baca (daftar/laporan/subsidi/mitra/performa/katalog) dan tulis (`simpan_promo`, `arsip_promo`, `pesan_promo`, `lepas_promo_tercatat`), log reservasi promo, pemulihan transaksi berpromo (cek kuota).
- [x] `simpan_koreksi_penjualan` (tambah/edit/hapus/pulihkan, pratinjau, idempoten, stok dilewati SO).
- [ ] Checkout akun non-tablet (`checkout_lama`): sengaja tidak diport — 30 hari terakhir 100% transaksi (2.449) lewat akun tablet; di MySQL jalur ini memberi galat jelas.

Hitungan jujur (31 Des 2026): **M1 30/30, M2 65/65 RPC** terdaftar di `rpc/index.ts` (95 total), 22 berkas uji / 81 tes pembanding PG vs MySQL lolos.

Catatan teknis:
- **Definisi produksi vs sandbox**: hash seluruh 95 fungsi publik + helper internal dibandingkan dengan produksi (SELECT saja). Yang berbeda hanya `promo_internal.simpan/pesan/mitra` (+ `masuk_pos_outlet` beda spasi, `qris_demo_internal.pos` khusus outlet demo). Definisi produksi disimpan di `database/postgres-baseline/006_promo_produksi.sql`, hanya untuk PG sandbox.
- **Vault** diganti tabel `rahasia_app` (terenkripsi kunci `MATOER_KUNCI_RAHASIA` di env server); trigger log khusus (`log_belanja`, `isi_nama_draft`, `catatan_reservasi`) dijalankan lapisan `rpc/tulis.ts`.
- **Sidik pratinjau koreksi penjualan** tidak identik byte dengan PG (skala numeric) → sesudah pindah cukup lihat pratinjau ulang.
- Uji pembanding mengecualikan nilai yang memang acak/berbeda: sidik yang memuat id acak/waktu kini, urutan `ORDER BY id` acak, dan `resep_hash`. Catatan cutover: `resep_hash` katalog POS dihitung ulang di sistem baru, jadi transaksi offline yang masih antre wajib tersinkron sebelum pindah (masuk daftar cek M7).
