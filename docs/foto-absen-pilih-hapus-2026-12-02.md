# Pilih foto untuk hapus — 2 Desember 2026

Maintenance & Penyimpanan → Foto & Pembersihan: centang per foto, pilih semua pada daftar yang ditampilkan, jumlah/ukuran pilihan, Batalkan pilihan, Hapus terpilih. Tidak ada pilihan awal. Bulk delete tidak memiliki fallback ke seluruh daftar; hanya path pilihan eksplisit yang ada pada snapshot daftar, unik dan maksimal100 lewat guard server existing.

Pencarian nama/outlet berlaku lokal pada maksimal100 foto yang dimuat, bukan seluruh database/periode. Batas ini disebut jelas di layar. Mengubah pencarian mengosongkan pilihan; perubahan rentang atau daftar path dari server me-remount panel sehingga pilihan lama tidak terbawa. Selama konfirmasi dan penghapusan, pilihan dikunci. Konfirmasi berisi jumlah, ukuran, periode dan konsekuensi permanen; batal tidak memanggil aksi hapus. Sukses mengosongkan pilihan dan menyegarkan daftar; kegagalan tetap menampilkan pesan dan dapat ditelusuri melalui audit existing.

Tombol Lihat memuat foto hanya saat diklik, menggunakan signed URL bucket absensi berlaku60detik. Server action memeriksa session Owner/Admin Pusat serta path; tidak memakai service role. Modal native dialog memakai focus awal, Escape dan tombol Tutup; hasil async tidak membuka kembali modal yang sudah ditutup. Tidak ada unduhan massal thumbnail, polling, perubahan retensi atau schema database. Catatan absensi tetap tersimpan.

Validasi: 12 tes pemilihan/retensi/worker dan3tes otorisasi signedURL lulus. UI1280/390 diuji pilihan individual, pilih semua, pencarian mengosongkan pilihan, cancel konfirmasi dan no-overflow. Mock memastikan API hapus hanya menerima fileterpilih; foto asli tidak dihapus untuk QA.
