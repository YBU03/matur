# Migrasi backend Matoer ke MySQL

Tujuan: pindah penuh dari layanan Supabase terkelola ke backend berbasis MySQL di Hostinger. Ini proyek konversi backend, bukan sekadar impor SQL PostgreSQL ke MySQL.

Lihat [STATUS.md](STATUS.md) untuk daftar tahap yang dicentang berdasarkan hasil uji.

## Isi yang sudah ada
- `scripts/migration/inventory.mjs`: inventaris offline dari kode/migrasi SQL, tanpa koneksi DB atau akses `.env`.
- `audit/pos-source-baseline.sql`: pembanding sumber POS per outlet/bulan operasional; hanya SELECT, tanpa salin/ubah data.
- `reports/pos-core-catalog.json` dan `schema/001_pos_core_staging.sql`: metadata aktif dan rancangan empat tabel inti POS untuk salinan uji; hasil generator `scripts/migration/generate-pos-core.mjs`. Skema ini belum boleh dipakai sebagai backend aplikasi.
- `schema/002_identity_access_staging.sql`, `scripts/migration/authz.mjs`, dan tes terkait: fondasi salinan identitas, sesi, penugasan serta izin outlet. Belum terhubung ke route aplikasi dan belum memindahkan kredensial.
- `schema/003_auth_otp_staging.sql` dan `scripts/migration/sandbox-auth.mjs`: prototipe OTP/sesi di sandbox, termasuk penebusan OTP atomik. Belum ada pengiriman kode atau login web nyata.
- `reports/source-inventory.md`: ringkasan baseline kandidat dependensi. JSONlokasi lengkap dihasilkan lokal dengan script (tidak disimpan diGit).
- `control/001_migration_control.sql`: pencatatan migrasi/checkpoint/rekonsiliasi pada sandbox tersendiri. **Belum skema bisnis Matoer.** Nilai pembanding kontrol disimpan sebagai teks desimal kanonis agar skala sumber belum diaudit tidak terpotong; worker harus memvalidasi dan membandingkan dengan aritmetika desimal eksak.
- `infra/hostinger/compose.mysql-sandbox.yml`: MySQL8.4isolated; aplikasi produksi tidak menggunakannya.

```sh
node scripts/migration/inventory.mjs
```

Inventaris statis adalah kandidat: fungsi/tabel bisa sudahdihapus/diganti, overload SQLdanpemanggilandinamis perlu ditinjau. Pada 14 Des 2026 kode terbaru memuat 512 nama fungsi historis dari migrasi, sementara schema `public` produksi memiliki 312 signature fungsi aktif. Validasi katalog sumber dengan cakupan yang sama tetap diperlukan sebelum port; jangan menjadikan jumlah historis sebagai ukuran data produksi.

## Urutan konversi dan bukti kelulusan
| Tahap | Pekerjaan | Bukti yang harus ada |
|---|---|---|
| M0 Fondasi | Inventaris, sandbox, kontrak tipe dan rencana | Script reproducible, pemisahan secret/data, validasi Compose/SQL pada MySQLnyata |
| M1 Identitas/akses | Akun, sesi, role/penugasan outlet, resetpassword | Uji izin negatif lintasoutlet; tidak bergantung izin UI; kompatibilitas hashdiverifikasi; tidak menjanjikan sesi lama bertahan |
| M2 Inti transaksi | Menu, varian, harga, kas/shift, transaksi/item, promo/voucher, void/koreksi | TransaksiSQLatomic, lockurutan konsisten, DECIMALexact, rollback, idempotencyunik, transaksi offline tidakganda, tidak ada nominal berubah |
| M3 Stok/gudang | Resep/satuan/kemasan, stok, kiriman/penerimaan, SO/waste | Stok & HPPbeku cocok, satuanpresisi, tidak ada gerak stok kedua |
| M4 Akunting | Catatan harian, biaya, setoran, proyek/RAB, laporan/bagihasil/BEP | Rekonsiliasi peroutlet/tanggal/shift/laporan serta rincian sumber lengkap |
| M5 Layanan lain | Absensi/HRD, fileprivat, notifikasi/realtime, scheduler, integrasi | Accessfile, retensi30hari, retrycallback, audit dan batasperan cocok |
| M6 Rehearsal | Fullcopy, delta/checkpoint, loadtest, restore/rollback | Manifest baris/checksum/total peroutlet/periode; denylistkirimpembayaran/notifikasi diujicoba |
| M7 Cutover | Sinkronfinal dan satu jalurpenulisan | Queue kasir terpetakan, writefreeze/pengalihan direncanakan; validasi dan observasi; sistemlama belumdihapus |

## Keputusan teknis wajib
- Pertahankan UUIDsumber sebagai identitas stabil. PK/FKdibandingkan case-sensitive; jangan menjadikan nama tampilan sebagai kunci.
- Rupiah/desimalkeuangan menggunakan DECIMAL, tidak FLOAT/DOUBLE. NilaiJSONnumeric dibaca tanpa pembulatan JavaScript. Skala tiapkolom ditentukan dari katalog dan nilai sumber, bukan asumsi seluruh rupiahinteger.
- UTCuntuk timestamp; tanggalbisnis/harioperasional03.00WIB dan pengecualian historis dipertahankan. Jangan mengubah shift menjadi tanggal kalender.
- PostgreSQLRPC/PLpgSQL/trigger/RLS tidak otomatis terbawa: konversi jadi servicebackend/transaksiSQLteruji. Semuaendpoint memeriksa penggunaaktif/peran/outlet; clienttidakmendapatkredensialMySQL.
- Sessionserver, cookieHttpOnly/Secure, CSRF/otorisasiAPI, pencabutanakun dan kebijakanpassword harus dirancang. Jangan menyalin passwordplaintext atau menebakdukunganhash.
- Array/JSONB, enum, partialindex, upsert, searchpath, advisorylocks, sequences, pgcrypto, pgcron/pgnet/vault harus dipetakan satu-satu. `utf8mb4`untukteks, kolasi tiapkolom disesuaikan; defaultcollation bukan keputusanuniknamausaha.
- Realtimepengganti berbasisevent/perubahan dengan pemeriksaan ulang; jangan mengembalikan pollingboros. Auth/storage tidak digantikan hanya dengan membuat tabel MySQL.
- File: salin objek + metadata/izin, cocokkan jumlah/ukuran/hash, lindungi signedlink/nota/bukti; databasebackup tidak memuat seluruh bytefile.
- Migrator harus idempotent/resumable, chunked, mencatat sumbercutoff danmapping; tidak memilih `INSERT IGNORE` sebagai cara menyembunyikan data gagal. Perbedaan masuk antrianinvestigasi, tidakdinolkan.
- Rollback setelah ada transaksibaru harus membawa data baruke sumberyangdipulihkan; pergantian DNSsaja tidakcukup. Hindari dua primarywriter selama transisi.

## Target waktu kerja
- 2–5Des2026: baseline dependensi, katalog aktif & kontrakpresisi, sandbox.
- 6–10Des: VPSujicoba aplikasi/tahaphosting dan fondasi autentikasiMySQL.
- 11–16Des: verifikasi & alihhosting sebelum17Des; konversibackend berlanjut.
- 17–27Des: port modul/rekonsiliasi/rehearsal bertahap sesuai ketergantungan.
- 28Des–awalJan2027: rehearsalakhir, sinkronfinal dan cutoverMySQL bila seluruh gate lulus. AwalJanuari adalah target pemilik, bukan klaim semua fungsi sudahsiap.

Status berikutnya dilaporkan per tahap; jangan menandai tahapM1–M7 selesai hanya karena folder/schema sandbox sudahada. Langgananlama baru dihentikan setelah kelulusan dan kebutuhanrollback ditetapkan.
