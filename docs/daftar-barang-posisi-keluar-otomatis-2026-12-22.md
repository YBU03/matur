# Daftar Barang PDF, Posisi Jadwal, Keluar Otomatis, Perbaikan Pita Versi (22 Des 2026)

## 1. Pita "Versi baru" (perbaikan bug)
- Penyebab: kode versi dari `Date.now()` di `next.config.ts` dievaluasi lebih dari sekali saat build → tampilan & server beda kode → pita muncul terus.
- Kini versi = commit git (`git rev-parse --short HEAD`). `VersiBaru` tidak lagi mengecek versi otomatis; pita merah hanya muncul bila Server Action benar-benar ditolak (halaman dibuka sebelum update).

## 2. Daftar Barang sesuai PDF
- Satuan disamakan PDF, nama tetap: semua `g` → `gr` (label), Gula Cair & Caramel Sauce ml → gr (angka tetap, 1 ml = 1 gr), Buah Lychee buah → pcs. Dicatat di `log_aktivitas` (`ubah_satuan_bahan`).
- `bahan.urutan` = nomor PDF 1–37; kolom baru `bahan.kelompok` (`bahan_baku` / `kemasan_snack` / `lainnya`). Brown Sugar, Set Cup Reg, Set Cup Hot = `lainnya` (urutan 91–93), masih dipakai resep.
- Bahan baru 38–41: Plastik, Mika Cheesecake, Paper Plate, Wooden Spoon (pcs, stok 0).
- Baris stok Kominot & UHB dilengkapi (stok 0, tidak menimpa). `barang_titipan.urutan` 42–57.
- Cookies n Cream & Lemonade tetap gram; bisa diubah ke pcs sendiri via ⚖️ Satuan.

## 3. Tab 📋 Daftar Barang (`/stok-masuk-keluar?tab=daftar`)
- RPC `daftar_barang_aksi` (Owner/Admin Pusat/Admin Gudang/Finance/HRD): tambah (stok 0 per outlet dicentang), ubah (nama/kelompok/kategori/urutan/minimum), ubah_satuan (faktor: 1 satuan baru = f satuan lama → stok, takaran resep, minimum, HPP dikonversi sekali; riwayat lama tetap satuan lama), hapus (belum pernah dipakai → dihapus dari daftar + baris stok 0; sudah dipakai → arsip), pulihkan, tambah_outlet. Semua dicatat di log.
- Badge kuning "Belum ada di [outlet] · Tambahkan". Outlet yang dicek = outlet dengan `tampil_dashboard_pos`.
- Dessert & Snack memakai data Titipan (`simpan_barang_titipan`/`hapus_barang_titipan`), tidak dobel.
- Filter: tanggal → outlet → **Terapkan** (data tidak dimuat ulang tiap ganti tanggal). Tabel Masuk–Keluar urut nomor PDF.

## 4. Posisi kerja di jadwal
- `jadwal_shift.posisi` (keterangan saja; absensi/gaji tidak berubah) + `outlet.posisi_jadwal` (default Bar min 1, Kitchen min 1).
- Trigger `isi_posisi`: penugasan baru mewarisi posisi terakhir orang itu di outlet.
- RPC `atur_posisi_jadwal`, `atur_posisi_outlet` (guard `kelola_sdm`, log). UI: pilihan posisi per orang di kartu hari, chip "⚠️ Kitchen 0/1", panel Posisi di tab Shift. Tampil di jadwal karyawan & Shift Marketing.

## 5. Keluar otomatis admin
- `perusahaan.mode_hemat.keluar_menit` (default 5, 0 = mati), diatur di `/pengaturan/pos`.
- Setelah layar tidur (mode hemat) N menit, halaman admin keluar ke `/login` dengan pesan. Tidak berlaku untuk `bebasKeluar()`: /kasir, /pos, /dashboard-pos, /pantau-pos, /karyawan, halaman login.
- Isian form terbuka disimpan sementara di perangkat (localStorage, 24 jam) dan ditawarkan "Pulihkan isian" setelah login kembali di halaman yang sama.
