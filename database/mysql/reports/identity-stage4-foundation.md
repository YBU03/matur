# Tahap 4: fondasi identitas dan izin pada sandbox

14 Desember 2026. Pekerjaan ini hanya pada branch migrasi dan database MySQL lokal tanpa port jaringan. Tidak ada perubahan ke login web produksi, Supabase Auth, atau data pengguna nyata.

Yang dibuat: `auth_area`, `auth_user`, `auth_assignment`, `auth_session` di `schema/002_identity_access_staging.sql`. UUID tetap sama dengan sumber. Password/PIN hanya memiliki kolom hash; salinan hash belum dilakukan. Token sesi hanya memiliki hash 32 byte, masa berlaku dan status pencabutan. Penugasan global, outlet, dan area dibedakan; duplikat scope global dicegah meski MySQL memperlakukan NULL berbeda pada indeks unik. Aturan izin terpisah di `scripts/migration/authz.mjs` selalu memerlukan akun aktif serta penugasan yang cocok. Role pusat yang mendapat akses outlet umum mengikuti `boleh_outlet` sumber; marketing tidak otomatis mendapat akses umum ke semua data.

Verifikasi: DDL berjalan pada MySQL 8.4.13 lokal. Tes MySQL dengan data buatan lulus untuk scope/role salah, penugasan global ganda, masa sesi, nonaktif akun dan pencabutan sesi. Empat tes izin negatif berbasis JavaScript lulus (total suite migrasi 12 tes lulus). Data buatan dibersihkan setelah tes.

Belum selesai: verifikasi format hash password Supabase Auth dan PIN yang aktif, login email/password, OTP/reset, sesi/cookie/CSRF, pencabutan sesi saat akun dinonaktifkan, migrasi perangkat POS, area aktual, serta proteksi seluruh route/RPC. Hash password yang tidak dapat diverifikasi harus melalui reset aman; jangan menyalin plaintext atau menganggap sesi Supabase tetap berlaku. Selama semua hal itu belum diuji end-to-end, tahap 4 tetap **belum dicentang** dan aplikasi tidak boleh diarahkan ke tabel ini.

## Uji lanjutan kompatibilitas hash

`credential-compat.mjs` memverifikasi hash bcrypt lama dengan `bcryptjs` versi tepat 3.0.3. Tes membuat hash `$2a$` memakai implementasi `libcrypt` yang terpisah, lalu menguji password benar/salah, PIN login akun dengan format `pin:<PIN>:<PIN_PEPPER>`, dan PIN shift yang meng-hash angka PIN langsung. Pepper yang panjang diuji karena bcrypt lama memotong input setelah 72 byte; hanya jalur PIN akun dengan pepper milik server yang mempertahankan perilaku itu. Password umum yang lebih dari 72 byte ditolak agar dua password dengan awalan sama tidak diterima sebagai setara.

Pengujian ini membuktikan interoperabilitas **hash sintetis**, bukan bahwa semua hash akun nyata berformat sama. Jangan mengekspor hash, PIN, pepper, atau token sesi ke laporan. Sebelum cutover, audit format/jenis hash secara agregat tanpa nilai rahasia dan uji login akun uji secara end-to-end di backend terpisah. Jalur OTP dan reset juga harus dibangun; jika hash tidak kompatibel, sediakan reset aman.

## Uji lanjutan sesi dan OTP sandbox

`sandbox-auth.mjs` menguji login password contoh, penerbitan token sesi acak 32 byte (hanya SHA-256 token disimpan), pembacaan sesi yang memeriksa status akun, logout/revokasi, dan OTP HMAC 6 digit dengan masa 10 menit serta batas 5 percobaan. Kode OTP dan kunci HMAC hanya berada di memori server penguji, tidak disimpan di tabel. `schema/003_auth_otp_staging.sql` menyediakan prosedur penebusan satu transaksi dengan `SELECT ... FOR UPDATE`; uji MySQL menunjukkan dua penebusan bersamaan menghasilkan tepat satu sukses. Kode reset tidak membuat sesi login. Semua akun/kode/nominal uji sintetis dan dibersihkan setelah tes.

Prototipe ini belum menyambung ke route Matoer, email/SMS, atau driver MySQL aplikasi. Pengiriman OTP, pembatasan frekuensi penerbitan per akun/IP, reset password yang benar, cookie HttpOnly/Secure/SameSite, CSRF, logging tanpa rahasia, dan izin DB terbatas masih harus diselesaikan. `auth_redeem_otp` tidak boleh diberi akses publik. Tahap 4 tetap **belum selesai** dan produksi tetap memakai Supabase Auth.
