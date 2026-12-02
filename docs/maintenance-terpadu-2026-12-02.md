# Maintenance & Penyimpanan terpadu — 2 Desember 2026

Owner/Admin Pusat kini memakai satu entri sidebar `/pengaturan/maintenance` dengan tab Ringkasan, Foto & Pembersihan, Mode Maintenance. Tab foto memuat panel retensi 7/30 hari, jadwal, filter tanggal, hapus manual dan riwayat yang sama; tidak menduplikasi mesin hapus atau mengubah kebijakan aktif.

Tautan lama `/pengaturan/foto-absen?dari=...&sampai=...` berotorisasi lalu redirect ke tab foto dengan filter tanggal dipertahankan. Form filter membawa `tab=foto`, revalidation aksi menyasar route baru juga. Pengaturan retensi dan hapus tetap memakai pemeriksaan server existing.

Ringkasan/mode tidak memanggil RPC daftar foto. Semua tautan tab menonaktifkan prefetch; tidak ada timer, polling, atau pengambilan metrik baru. Pada tab foto, daftar dan konfigurasi dimuat paralel setelah pemeriksaan akses. CPU/RAM/Disk I/O/backup diberi label belum terhubung; tidak menampilkan angka rekaan atau status sehat yang belum diukur. Integrasi VPS dan fitur download/backup tetap backlog terpisah.

Mode maintenance tidak diaktifkan oleh navigasi; tombol existing dan konfirmasi tetap dipakai. Tidak ada perubahan database, penjualan, stok, shift, atau force refresh POS.
