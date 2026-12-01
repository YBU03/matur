# Kompres otomatis foto absen — 1 Desember 2026

Foto baru pada absen masuk/pulang (Ruang Karyawan dan tablet, memakai AbsenView yang sama) diproses dari canvas kamera sebelum diunggah. JPEG mencoba kualitas 0,84/0,78/0,72 dengan dimensi maksimum 960, 800, lalu 720 piksel; tidak memperbesar gambar kecil. Setiap percobaan memakai piksel sumber, bukan mengompres ulang JPEG hasil percobaan sebelumnya. Target 250 KiB; jika belum tercapai pada batas kualitas/dimensi, hasil terkecil dipertahankan dengan penjelasan di pratinjau, tidak terus menurunkan kualitas.

Kamera menampilkan status Mengompres foto dan mencegah jepret ganda selama pemrosesan. Jika encode gagal, tampil pesan untuk mencoba ulang; tidak mengunggah foto kosong. Pratinjau menampilkan ukuran aktual KB dan resolusi, serta arahan memastikan wajah jelas. Ambil ulang tersedia sebelum Kirim Absensi. Tidak ada unggahan sampai tombol Kirim Absensi ditekan.

Kompresi tidak memproses ulang foto lama; kebijakan retensi dijelaskan di bagian berikutnya. Jalur unggahan JPEG, GPS, waktu server, dan data absensi tetap. Helper kompres umum untuk profil/nota tidak diubah. Ini penghematan ukuran unggahan foto, bukan perubahan Disk IO database. Ukuran file bergantung pada isi foto; target bukan jaminan kualitas visual otomatis, sehingga pengguna tetap memeriksa pratinjau.

Pengujian meliputi target ukuran, batas kualitas/resolusi, gambar kecil tidak diperbesar, encode dari piksel asli, dan kegagalan encode. QA browser memakai kamera simulasi Chrome pada komponen AbsenView sebenarnya, tanpa mengirim POST absensi.

## Tambahan yang disetujui: foto sementara

Pemilik memilih masa simpan 30 hari, berlaku juga foto lama yang lewat batas, serta penghapusan lebih awal oleh admin. File bucket privat `absensi` dibersihkan lewat Storage API, bukan SQL DELETE metadata. Catatan absensi dan referensi sumbernya tetap disimpan. Foto yang sudah tidak tersedia ditandai pada riwayat pribadi; rekap HRD menjelaskan masa simpan.

`/pengaturan/foto-absen` (menu Owner/Admin Pusat): filter tanggal unggah WIB, ukuran total, daftar karyawan/outlet, hapus per foto atau 100 foto dalam daftar, konfirmasi penghapusan permanen, dan riwayat. Backend memeriksa peran serta bucket; karyawan/HRD/Finance tidak memperoleh hak hapus. Foto di bucket lain tidak ikut.

Pekerja Supabase Edge Function `retensi-foto-absen` dijadwalkan pg_cron setiap 03.00 WIB. Secret acak 256-bit tersimpan di Vault, bukan repo atau peramban. JWT gateway dimatikan karena fungsi mengautentikasi secret lewat RPC service-role-only. Default HTTP request adalah dry-run. Pemanggilan tanpa secret/secret salah ditolak sebelum penghapusan. Maksimal 100 foto per batch, 10 batch per pemanggilan. API gagal menghentikan proses; jadwal berikutnya mengambil kandidat yang masih ada. Proses mulai/hasil/gagal tercatat dalam Log Aktivitas, termasuk aktor dan jumlah.

Migrasi `20261201063236_retensi_foto_absen.sql`. Tidak mengubah paket Supabase, kapasitas compute, data kehadiran, GPS, jam, atau foto profil/nota. Audit menyimpan metadata penghapusan, bukan salinan foto. Hak lihat foto yang tersisa tetap mengikuti kebijakan sebelumnya, dengan tambahan akses kelola file bagi Owner/Admin Pusat.

Migrasi lanjutan `20261201064432_retensi_foto_absen_izin_tercatat.sql` menyesuaikan pengaman lama bukti foto: penghapusan foto yang terhubung absensi hanya diizinkan jika ada proses menunggu dalam log (maksimal 15 menit), path cocok, dan aktor admin yang sama, atau service-role untuk foto >30 hari. Pengaman Storage bawaan tetap berlaku; tidak menghapus metadata lewat SQL. Percobaan awal terhenti oleh pengaman lama dan tercatat gagal; sesudah penyesuaian, pembersihan melalui API berhasil.

Verifikasi produksi: dry-run HTTP200 menemukan 22 kandidat; pemanggilan aktual berikutnya HTTP200 menghapus 22 foto (1.783.490 byte), menyisakan 461 foto dan nol kandidat lewat batas. Hash serta jumlah 252 baris absensi sebelum/sesudah sama persis. Jadwal aktif 03.00 WIB. Endpoint tanpa secret ditolak HTTP401, RPC anonim tidak berhak, Finance ditolak. Seluruh 758 tes/140 file, TypeScript, ESLint dan build lolos; pengujian SQL pengaman serta worker diulang setelah penyesuaian. Foto simulasi kamera menghasilkan JPEG 960×960; alur ambil ulang/pratinjau dan panel konfirmasi diuji di HP/tablet tanpa mengirim absensi baru.
