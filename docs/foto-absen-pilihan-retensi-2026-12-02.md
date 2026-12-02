# Pilihan masa simpan foto absen — 2 Desember 2026

Owner/Admin Pusat membuka `/pengaturan/foto-absen`. Pilihan global 7/30 hari sejak unggah dan jadwal harian pukul 03.00 WIB atau H-7 sampai akhir bulan (tanggal terakhir dikurangi 7, inklusif). Pada jadwal akhir bulan foto dapat disimpan lebih lama dari umur yang dipilih. Default sebelumnya 30 hari/harian dipertahankan sampai admin mengonfirmasi perubahan.

Pratinjau menghitung jumlah/ukuran foto yang sudah melewati umur pilihan, termasuk foto lama; bukan jumlah pasti saat cron berjalan. Pembacaan konfigurasi biasa tidak menghitung seluruh penyimpanan. Menyimpan konfigurasi tidak menghapus file. Konfirmasi wajib di UI, perubahan diperiksa versi dan diaudit. File baru tidak boleh dihapus otomatis sebelum batas umurnya. Catatan absensi/jam/lokasi dan rekap tidak diubah.

Jadwal cron existing 20.00 UTC (03.00 WIB) tetap satu. Pada pilihan akhir bulan fungsi pemicu melewati pemanggilan worker di luar jendela, tanpa scan storage. Worker existing maksimal 10 batch x 100 file per pemanggilan. Antrean, persiapan penghapusan, dan guard bukti memeriksa aturan konfigurasi saat ini; penghapusan tetap melalui Storage API. Tidak ada polling UI, timer baru, backup atau salinan file baru. Pengaturan backup tidak berubah.

Tabel konfigurasi di skema privat dengan RLS dan tanpa grant tabel; endpoint publik security invoker memanggil implementasi privat berotorisasi Owner/Admin. Anon tidak mendapat EXECUTE. Akses service role untuk penghapusan tetap perlu rahasia Vault existing. Informasi advisor RLS tanpa policy pada tabel privat ini disengaja (akses langsung ditolak).

Validasi: PGlite menjalankan migrasi asli dan guard; uji umur 7/30, tidak menghapus absensi, role terlarang, rahasia worker, versi basi, jadwal Februari/Desember/pergantian tahun; worker mock Storage API. Tidak menghapus foto nyata untuk pengujian.

Panel gabungan CPU/RAM/backup/download ZIP adalah pekerjaan terpisah; perubahan ini hanya pengaturan retensi foto yang telah disetujui terakhir.
