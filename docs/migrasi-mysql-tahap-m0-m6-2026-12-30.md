# Migrasi Supabase → MySQL Hostinger: posisi tahap per 30 Desember 2026

Branch kerja: `claude/migrasi-mysql-m0-m6` (dari `codex/migrasi-hostinger-mysql` + merge produksi `ccr-2427af56-yvuskv`).
**Produksi tidak disentuh.** Database produksi hanya dibaca (SELECT lewat MCP). Tidak ada migrasi, data dump atau kredensial di Git.
Supabase tetap database utama; **M7 (pindah sungguhan) belum dilakukan**.

## Ringkasan jujur

| Tahap | Isi | Status |
|---|---|---|
| M0 Fondasi | Salinan skema lokal = produksi, sandbox MySQL 8.4, keputusan tipe, DDL semua tabel | **Selesai** (dengan catatan 28 fungsi, lihat bawah) |
| M1 Identitas & akses | Pengganti Supabase Auth + RLS di service backend | **30/30 RPC + RLS + auth selesai** (30 Des) |
| M2 Inti transaksi POS | Port RPC POS/kas/promo | **65/65 RPC selesai** + uji pembanding (30–31 Des) |
| M3 Stok & gudang | Port RPC stok/resep/gudang | **37/37 RPC dipakai aplikasi selesai** + uji pembanding (31 Des) |
| M4 Akunting & laporan | Port RPC laporan/rekap | **22/22 RPC dipakai aplikasi selesai** + uji pembanding (31 Des) |
| M5 HRD, notifikasi, lain-lain | Port RPC sisa, trigger, siaran realtime, file storage | **Selesai di sandbox** (1 Jan 2027): semua RPC aplikasi + layanan, file 11 bucket, siaran, tugas terjadwal |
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
# Target = MariaDB 12.3 (sama dengan Hostinger). Sandbox MySQL 8.4 lama (port 3307) hanya arsip.
docker run -d --name matoer-maria -e MARIADB_ROOT_PASSWORD=sandbox-lokal -e MARIADB_DATABASE=matoer \
  -p 127.0.0.1:3308:3306 mariadb:12.3 --transaction-isolation=READ-COMMITTED --local-infile=0 --character-set-server=utf8mb4
node scripts/migration/generate-mysql-ddl.mjs     # DDL
# muat schema/001…006, auth/001…003 (klien --default-character-set=utf8mb4)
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

## Progres M3 & M4 (31 Des 2026)

Masih hanya sandbox lokal di branch `claude/migrasi-mysql-m0-m6`. Produksi, Supabase dan Hostinger tidak disentuh; definisi fungsi produksi hanya dibaca (SELECT).

**M3: stok, titipan, resep/HPP, gudang (37 RPC)**
- [x] Titipan (13): simpan/hapus barang, isi, masuk/ubah/hapus, keluarkan/jadikan titipan, rekap & pergerakan harian.
- [x] Stok outlet: `stok_realtime`, kartu stok harian, potong susulan (idempoten), transfer/tujuan, `kelola_stok_outlet`, `laporan_stok_outlet`.
- [x] Resep/HPP/menu: `atur_resep_menu`, `atur_varian_menu`, `atur_rumus_hpp`, `tambah_hpp`, `cek_resep_menu`, `salin_katalog_outlet`.
- [x] Gudang: pergerakan, forecast, buffer, dokumen, laporan laba; `simpan_opname_terukur`, `terima_belanja_bahan`, `analisis_menu_jam`, `persediaan_bulanan`.

**M4: akunting & laporan (22 RPC)**
- [x] Dasar akunting: `atur_tabel_harian`, kategori biaya, `simpan/hapus_laporan_internal` (pemicu jaga reimburse ikut), `karyawan_laporan`, `periode_laporan`, `jam_penjualan_tanggal`.
- [x] Catatan Harian: `rekap_harian`, `rincian_harian`, `sesi_catatan_harian`, `riwayat_perbaikan_harian`, `koreksi_biaya_final`.
- [x] Jadwal & marketing: `kelola_jadwal_harian`, `laporan_marketing_diskon`, `analisis_penjualan`.
- [x] Laporan lanjut: `kelola_laporan_lanjut` (pembayaran, meeting, persetujuan, notulen; idempoten), `peserta_meeting_laporan`, `kontak_mitra_laporan`, `simpan_rekening_mitra_laporan`.
- [x] `laporan_rincian_halaman` (halaman bertahap + sidik), `proyeksi_laporan` (pendapatan tunai/non-tunai, persediaan akhir sistem, harian).

Hitungan (31 Des 2026): **M1 30 + M2 65 + M3 37 + M4 22 = 154 RPC** terdaftar di `rpc/index.ts`; suite penuh: **34 berkas uji / 112 tes pembanding PG vs MySQL lolos semua**.

Catatan teknis M3/M4:
- **Pemicu tabel** yang dijalankan lapisan `rpc/tulis.ts`: log `catat_log` (semua tabel berlog), menu, titipan_masuk, penjualan_manual, kiriman (nomor/pembuat), outlet, jadwal_shift (isi posisi, lindungi riwayat saat ubah/hapus lewat `SEBELUM_HAPUS`), shift_outlet (jaga jam), notifikasi pengajuan izin, jaga reimburse laporan_bulanan/laporan_internal. Kolom default `auth.uid()` diisi lewat peta `DEFAULT_UID`.
- **Perbaikan baseline 007**: drift skema sandbox vs produksi dibetulkan, termasuk check `mutasi_stok` jenis `'marketing'`.
- **File storage menunggu M5**: cek keberadaan foto/logo/bukti bayar (`storage.objects`) belum ada di MySQL, jadi RPC yang mensyaratkan berkas terunggah (logo dokumen gudang, bukti transfer laporan) menolak sampai tabel objek M5 dipasang.
- **Pembanding**: transformasi `hasil` untuk urutan PostgreSQL yang tak tentu (jam, riwayat seri, item/bayar, outlet promo), pembungkus fungsi pengembali tabel, fixture per uji dengan mode replika.
- **Waktu**: `CURRENT_TIMESTAMP` MySQL per pernyataan, sedangkan `now()` PostgreSQL per transaksi. Dedup riwayat yang mengandalkan "waktu sama dalam satu transaksi" bisa berbeda mikrodetik di data hidup; perlu dicek saat gladi data asli.
- Angka numeric tanpa batas PostgreSQL disimpan `DECIMAL(38,10)` (perbedaan yang diterima sejak M0).

## Progres M5 (1 Januari 2027)

Tetap hanya sandbox lokal di branch `claude/migrasi-mysql-m0-m6`. Produksi, Supabase dan Hostinger tidak disentuh.

**A. RPC sisa**
- [x] HRD & absensi, gaji final/buka/slip manual/rekening (`gaji-final.ts`), proyek lanjut (progres, timeline, belanja proyek), pengaturan (maintenance, mode hemat, skema outlet, `sidik_dashboard`), lain-lain (waste, lembar bantu, status pesanan, terima pembelian, izin diskon, daftar barang, QRIS demo, push mati), data simulasi.
- [x] **Semua 203 RPC yang dipanggil aplikasi/Edge** + 14 RPC layanan (tugas terjadwal, retensi foto, BNI/SNAP) = **217 RPC** terdaftar di `rpc/index.ts`.

**B. File storage (pengganti Supabase Storage)** — `src/lib/mysql/berkas/`
- [x] Metadata di `storage__objects`; isi file di backend **disk** (`MATOER_BERKAS_DIR`, tulis atomik, anti path traversal). Antarmuka `Backend` siap untuk S3 bila dipilih pemilik.
- [x] Kebijakan akses 11 bucket = port 36 kebijakan RLS `storage.objects`: **1.161 kasus (14 peran × objek × baca/unggah/ganti/hapus) identik dengan PostgreSQL**.
- [x] Batas ukuran & tipe file per bucket sama dengan produksi; tautan bertanda HMAC (unduh/unggah, kunci turunan `MATOER_KUNCI_RAHASIA`), URL publik hanya bucket `menu` & `qris`.
- [x] Penjaga `jaga_foto_absensi`: foto absensi yang dirujuk absensi hanya bisa dihapus lewat proses tercatat (log "dimulai" ≤ 15 menit).
- Catatan: isi file dihapus setelah metadata; bila transaksi batal setelah file terhapus, dibutuhkan pemeriksa file yatim (dibuat saat beralih).

**C. Realtime** — `src/lib/mysql/siaran.ts`
- [x] Pengganti `siar_perubahan`, `sinyal_dashboard`, `sinyal_antrean_pos`: topik `t:<tabel>[:outlet|:pengguna|:id]` **sama persis**, disiarkan **setelah COMMIT** (rollback = tidak ada siaran) lewat hub + SSE `GET /api/siaran`. Kebijakan dengar sama (login wajib, notifikasi hanya milik sendiri).
- [x] Uji pembanding: outlet yang revisinya naik, gudang_revisi, antrean dan himpunan topik identik dengan PG (stok, notifikasi, transaksi, item, belanja proyek, penugasan, RPC kategori biaya).
- Perbedaan yang disengaja: revisi sinyal naik **sekali per transaksi per outlet** (PG: per baris). Klien hanya memakai revisi sebagai sidik, jadi perilaku sama dengan tulisan database lebih sedikit.
- Hub berada di memori satu proses Node. Jika kelak lebih dari satu proses/instance, hub perlu diganti Redis/pub-sub.

**D. Tugas terjadwal & fungsi Edge** — `src/lib/mysql/tugas.ts`
- [x] 3 cron Supabase: `kosongkan-sampah` (19:15 UTC), `tutup-kas-otomatis` (menit 23 tiap jam), `bersihkan-foto-absen-30-hari` (20:00 UTC) → `POST /api/tugas/<nama>` dengan header `x-tugas-kunci` (env `MATOER_TUGAS_KUNCI`), dipanggil cron Hostinger/VPS.
- [x] Fungsi Edge `retensi-foto-absen` (otomatis + manual) diport; uji ujung ke ujung dengan file sungguhan di disk.
- [x] Fungsi Edge `matoer-bni` & `matoer-snap-sandbox`: 9 RPC layanan diport + adaptor `adaptorBni`, `adaptorBniInbound`, `rpcLayanan` agar `handleBni/handleInbound/handleSnap` dipanggil langsung dari route Next.js. Inbox tetap inbox: **tidak menandai transaksi POS lunas**.
- Pengingat shift/notifikasi stok tidak ada di cron Supabase (berjalan lewat pemicu yang sudah diport).

**Celah yang ditemukan & ditutup di M5**
- **11 indeks unik parsial** PG (mis. satu kas POS tim terbuka per outlet, satu absensi per jadwal, izin aktif unik, kemasan menu unik, anti dobel impor transaksi) sebelumnya hanya "dijaga service". Kini dipasang sebagai **indeks fungsional MySQL** (`database/mysql/schema/006_unik_parsial.sql`) dengan nama indeks PG, sehingga pesan galat sama. Data sandbox lolos semua indeks.
- **Pemicu biaya_outlet** (jaga belanja langsung, tempel/validasi sesi laci, kunci sesi final) dan **pemicu status RAB tertunda** (DEFERRABLE, dijalankan sebelum commit lewat antrean `tunda`).
- **Kolom turunan** `belanja_proyek_item.jumlah` (`005_kolom_turunan.sql`; alat salin melewatinya).

**Perbedaan yang diterima (dicatat untuk gladi)**
- `hapus_langganan_mati`: di MySQL selalu menolak bila rahasia `push_secret` belum disimpan (PG: perilaku tergantung pengaturan). Rahasia wajib diisi ulang di `rahasia_app` saat pindah.
- `isi_data_simulasi`: angka acak berbeda dari PG (PRNG ber-seed sendiri); struktur data sama. Hanya untuk outlet simulasi.
- `CURRENT_TIMESTAMP` per pernyataan vs `now()` per transaksi (lihat catatan M3/M4).
- **Rahasia Vault tidak ikut disalin** (sengaja, rahasia tidak boleh keluar dari Vault lewat alat salin). Saat pindah, pemilik mengisi ulang: PIN_PEPPER, VAPID, PUSH_SECRET, BNI (client secret, private key, API secret), SNAP sandbox, secret retensi foto.

**Env server baru (tanpa nilai di Git):** `MYSQL_URL`, `MATOER_KUNCI_RAHASIA` (32 byte base64), `MATOER_BERKAS_DIR`, `MATOER_TUGAS_KUNCI`.

**Belum (di luar M5, sesuai arahan):** mengalihkan halaman aplikasi ke MySQL, memasang route `/api/berkas/*`, `/api/siaran`, `/api/tugas/*`, memindahkan file produksi, memilih tempat file (disk vs S3).

Hitungan (1 Jan 2027): **217 RPC** terdaftar; suite penuh **45 berkas uji / 139 tes pembanding PG vs MySQL lolos semua** (±14 menit).

## Penyesuaian ke MariaDB Hostinger (1 Januari 2027)

Cek server lewat SSH (SSH dinyalakan sementara lalu **dimatikan lagi**): database paket Hostinger `u382922861` adalah **MariaDB 12.3.4**, bukan MySQL 8. Setelan penting: `transaction-isolation = READ-COMMITTED` (sama dengan PostgreSQL), `local-infile = 0`. Belum ada database yang dibuat di akun.

Sandbox baru `matoer-maria` (MariaDB 12.3.4, setelan sama dengan Hostinger) dipakai sebagai target. Perubahan:

| Bagian | MySQL 8 (lama) | MariaDB (sekarang) |
|---|---|---|
| CHECK pola teks (8 buah) | `REGEXP_LIKE(x, pola, 'c')` | `x REGEXP '(?-i)pola'` / `'(?i)…'` (MariaDB menolak REGEXP_LIKE di CHECK) |
| 11 indeks unik parsial | indeks fungsional | kolom `VIRTUAL INVISIBLE _u_<nama>` + UNIQUE INDEX bernama PG; uuid dibungkus `RTRIM()` (kolom CHAR tidak boleh langsung di kolom virtual berindeks) |
| 4096 slot kunci aplikasi | CTE rekursif + `cte_max_recursion_depth` | perkalian 16×16×16 (portabel) |
| Alat salin data | `LOAD DATA LOCAL INFILE` | `REPLACE … VALUES` per ±4 MB (local-infile dimatikan di Hostinger) |
| Kesamaan JSON (idempotensi perintah, outlet_ids) | `CAST(? AS JSON)` | `JSON_EQUALS()` (JSON MariaDB = teks, dibandingkan nilainya) |
| Kunci baca | `FOR SHARE` | `LOCK IN SHARE MODE` |
| Subkueri berkorelasi di tabel turunan | didukung | ditulis ulang (`JSON_ARRAYAGG(DISTINCT …)`) |
| Campuran kolasi uuid ascii × teks CAST | otomatis | `CAST(kolom AS CHAR)` eksplisit (2 kueri potong stok resep varian) |
| Galat CHECK | errno 3819 | errno 4025 ikut diterjemahkan ke pesan PostgreSQL |

Hasil: salin data sandbox **157 tabel / 10.748 baris, 0 selisih, 0 FK yatim**; suite pembanding PG vs MariaDB **45 berkas / 139 tes lulus**. Keuntungan MariaDB: angka desimal di JSON disimpan apa adanya (tidak jadi double seperti MySQL). Driver `mysql2` membaca kolom JSON MariaDB sebagai objek (diverifikasi).

Catatan: kode kini menargetkan MariaDB (`JSON_EQUALS` tidak ada di MySQL 8). Dokumen/komentar yang menyebut "MySQL" berarti keluarga MySQL/MariaDB.
