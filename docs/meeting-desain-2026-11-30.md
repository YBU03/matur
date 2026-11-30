# Desain Meeting Laporan — 30 November 2026

Gas pemilik untuk memperbaiki tampilan daftar meeting akunting/manajemen dan mitra, termasuk keadaan kosong. Tema krem/putih/oranye/cokelat Matoer, responsif HP/tablet/desktop.

- Header berikon dan tombol Ajukan Meeting tetap menuju pemilihan laporan pada /laporan/rekap.
- Ringkasan Menunggu tanggapan (diajukan + jadwal_pengganti), Terjadwal, Selesai berdasarkan seluruh meeting yang boleh dibaca; bukan angka fiktif atau hanya hasil filter.
- Tab status, filter outlet dan rentang tanggal jadwal WIB melalui GET. Tanggal tidak valid diabaikan; rentang terbalik dinormalisasi. Status lama pada URL tetap didukung.
- Kartu menampilkan outlet, bulan laporan, agenda, jenis online/tatap muka, jumlah peserta, jadwal dan durasi, tautan/lokasi yang tercatat. Nama peserta dan tindakan tetap di detail existing. Usulan jadwal dibedakan dari jadwal disepakati. Meeting terdekat mengikuti hasil filter.
- Empty state membedakan belum ada meeting dari tidak ada hasil filter. Panduan proses + tombol pilih laporan/reset filter.
- Tautan kartu mengarah ke anchor meeting yang benar di /laporan/[id]/tindak-lanjut. Bagian meeting di detail mengikuti badge/tampilan baru dan tautan kembali, tanpa mengubah form atau tindakan backend.

Batas akses tetap Owner/Admin Pusat/Finance/Mitra untuk daftar. Semua query memakai klien sesi + RLS yang sudah ada. Metadata laporan dibatasi laporan asli tidak dihapus dan RLS. Tidak ada service role, perubahan RLS/grant, migrasi, perubahan pembayaran/publikasi/meeting/status/peserta, notifikasi otomatis baru atau polling.

QA memakai fixture saja; seluruh POST diblokir. Desktop1440px dan HP390/320px diperiksa: tidak overflow, GET filter outlet menghasilkan kartu yang sesuai, tautan anchor laporan/meeting tepat, keadaan kosong mitra terlihat. Tidak ada jadwal nyata dibuat/disepakati saat uji.

Validasi: 722 tes / 131 berkas lolos, termasuk lima pengujian baru filter tanggal WIB/outlet/status, input tidak valid, empty state mitra, dan anchor detail. Tes SQL existing tetap memeriksa batas akses peserta dan persetujuan jadwal. Halaman QA serta pengecualian middleware telah dibersihkan sebelum build produksi.
