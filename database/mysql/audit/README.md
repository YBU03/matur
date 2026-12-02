# Audit aktif dan kontrak ketepatan migrasi

Snapshot `reports/active-catalog.json` diambil pada 2 Desember 2026 melalui pembacaan metadata dengan `BEGIN READ ONLY`. Pemeriksaan ini tidak membaca isi tabel bisnis, password, default kolom, kode fungsi, aturan policy atau objek storage. Snapshot mencakup 154 tabel aplikasi, 505 signature fungsi, 205 kolom inti dan 49 kolom numerik. Layanan Auth/Storage/Vault tetap memerlukan rencana migrasi tersendiri.

Ada 28 kolom NUMERIC tanpa batas precision/scale dan 8 kolom FLOAT/REAL yang memerlukan pemeriksaan khusus. Jangan memaksanya menjadi DECIMAL default lalu membulatkan data. Sebanyak 24 kolom inti belum memiliki kandidat tipe otomatis. `schema-plan.md` adalah rencana dengan gate pemeriksaan, bukan DDL lengkap: default, FK, enum, indeks, kolasi, trigger, RPC dan RLS belum dikonversi. Kehadiran 189 RPC kode pada snapshot aktif bukan bukti fungsi MySQL sudah dibuat.

Regenerasi laporan lokal, tanpa menghubungi server:

```sh
node scripts/migration/inventory.mjs
node scripts/migration/plan-schema.mjs
node scripts/migration/rpc-readiness.mjs
node --test scripts/migration/test/*.test.mjs
```

`active-catalog.sql` hanya dijalankan melalui akses database yang berizin. Jika sumber berubah, ambil snapshot baru dan tinjau perbedaannya sebelum menentukan DDL. Urutan field array dijelaskan dalam `columns_order`. Metadata tidak menggantikan pemeriksaan nilai aktual dan audit constraint.

## Pembanding data offline

Siapkan empat path berbeda di `database/mysql/private/`: array sumber, array target, kontrak field dan laporan keluaran baru. Contoh kontrak:

```json
{"key":"id","decimalFields":["subtotal","diskon","total"],"exactFields":["outlet_id","status"]}
```

Nominal dan kuantitas pada input harus berupa **string desimal**. Ekspor dari sumber dengan cast ke teks atau decoder presisi; driver MySQL juga harus mempertahankan DECIMAL/BIGINT sebagai string. JSONB dan arsip Excel memerlukan penanganan angka dalam payload yang sama telitinya. Jangan mengubah angka yang sudah kehilangan presisi dalam JavaScript Number menjadi string dan menganggapnya eksak.

```sh
node scripts/migration/reconcile-files.mjs database/mysql/private/source.json database/mysql/private/target.json database/mysql/private/contract.json database/mysql/private/report-new.json
```

Alat ini hanya membaca file lokal, tanpa koneksi database atau impor. Path di luar direktori private, symlink yang keluar, path berimpit dan penimpaan laporan ditolak. Kode keluar: 0 jika cocok, 2 jika ada selisih, 1 jika input tidak valid. Laporan berizin 0600 dapat berisi ID selisih dan total sensitif; Gitignore bukan enkripsi.

Kerjakan per chunk, outlet dan periode sesuai rencana rehearsal. Jangan memuat seluruh database besar ke RAM. CLI ini belum menjadi migrator dengan checkpoint. Kecocokan field yang dipilih juga belum membuktikan kecocokan seluruh field.

Pembanding memeriksa ID dan field per baris, selain total. Angka di luar `Number.MAX_SAFE_INTEGER` tetap eksak; skala berbeda dengan nilai sama dinormalisasi. Nilai 0.7 berbeda dengan 700, dan null berbeda dengan 0. Nilai yang tidak muat DECIMAL ditolak, bukan dibulatkan. Penjumlahan memakai BigInt dengan skala desimal yang sesuai.

Sumber batas DECIMAL MySQL: https://dev.mysql.com/doc/refman/8.4/en/precision-math-decimal-characteristics.html

## Berikutnya sebelum port pertama

1. Lengkapi metadata PK/FK, indeks unik, enum, policy serta profil presisi melalui akses berizin. Data bisnis tidak masuk Git.
2. Tetapkan kontrak autentikasi, sesi, pencabutan akses dan role/outlet, termasuk uji negatif untuk Marketing, Pemantau dan Tablet. Properti UI `ROLES.allOutlets` tidak cukup sebagai otorisasi backend.
3. Buat skema bisnis MySQL berversi dan service pengganti satu RPC baca, lalu uji integrasi pada MySQL nyata setelah Docker/VPS tersedia.
4. Lanjutkan jalur penulisan dengan lock, idempotensi, rollback dan rekonsiliasi. Jangan mengaktifkan dua primary writer selama transisi.
