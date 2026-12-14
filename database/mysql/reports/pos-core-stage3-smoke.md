# Uji skema POS inti pada MySQL 8.4

Tanggal: 14 Desember 2026. Target: MySQL Community Server 8.4.13 dari distribusi resmi, dijalankan lokal pada socket `/tmp/matoer-mysql-stage3/mysql.sock` dengan `--skip-networking`. Database `matoer_mysql_sandbox` hanya berisi skema salinan dan contoh buatan. Tidak ada koneksi ke aplikasi Matoer atau kredensial produksi.

Perintah uji:

```sh
mysql --socket=/tmp/matoer-mysql-stage3/mysql.sock -uroot -e 'CREATE DATABASE matoer_mysql_sandbox CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci'
mysql --socket=/tmp/matoer-mysql-stage3/mysql.sock -uroot < database/mysql/schema/001_pos_core_staging.sql
python3 scripts/migration/test-pos-core-mysql.py --mysql /path/to/mysql --socket /tmp/matoer-mysql-stage3/mysql.sock
```

Hasil: DDL empat tabel berhasil tanpa error. Uji otomatis lulus untuk 5 indeks bernama, relasi outlet–sesi–transaksi–item, nominal `9007199254740993` tanpa kehilangan presisi, mikrodetik UTC, objek JSON promo, array JSON varian, serta penolakan `client_id` duplikat, item tanpa transaksi, varian bukan array, status tidak sah, dan kuantitas nol. Setelah pengujian, contoh buatan dihapus; empat tabel kosong.

Batas hasil: ini menguji bentuk skema, bukan bukti bahwa seluruh fungsi Supabase sudah pindah. FK ke tabel lain, Auth/RLS, RPC, promo/voucher, stok, akunting, data sumber sebenarnya, dan aplikasi masih perlu tahap lanjutan. Database uji lokal dibatasi socket; tes ini belum dijalankan di VPS Hostinger karena VPS belum tersedia.
