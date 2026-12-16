# Resep satuan fleksibel, Resep & HPP Menu di Akunting, data resep lengkap (17 Des 2026)

## Fitur
- **Editor resep** (`src/components/editor-resep.tsx`, dipakai di `/hpp-menu` dan `/menu-varian/[id]`):
  - takaran per bahan bisa diketik dalam satuan apa saja yang cocok: gram/mg/ons/kg, ml/sdt/sdm/oz/cup/liter, pcs/buah/lusin, atau satuan beli bahan (pack/botol/kaleng, memakai `bahan.konversi`). Logika di `src/lib/satuan-takaran.ts`.
  - Takaran **disimpan tetap dalam satuan pakai** (`resep.takaran`, 3 desimal). Satuan yang dipilih disimpan di kolom baru `resep.satuan_tampil` (tampilan saja). Mesin transaksi/potong stok/HPP **tidak berubah**.
  - Baris menampilkan "= X satuan pakai dipotong dari stok per porsi", biaya, dan peringatan (`cekTakaran`) bila takaran janggal.
  - Tombol **🧮 Dari 1 batch**: total bahan per batch ÷ jumlah porsi → takaran per porsi (mis. 2,85 g garam untuk 25 porsi = 0,114 g).
- **Akunting**: menu "Edit HPP Menu" menjadi **Resep & HPP Menu** (`/hpp-menu`). Halaman ini punya panel **Pemeriksaan resep** dengan tombol **🧾 Isi resep** (`/hpp-menu?resep=<id>` membuka editor) dan **🧁 Jadikan titipan**. Finance boleh mengedit resep (sudah diizinkan RPC).
- **Jadikan titipan**: RPC `jadikan_titipan(p_menu, p_harga, p_produsen, p_kelompok, p_satuan)` → `menu.titipan=true`, membuat/menghubungkan `barang_titipan` (isi 1), resep lama diarsipkan (deleted_at), log `jadikan_titipan`.
- **Pemeriksaan resep** (`cek_resep_menu`) tambahan: `titipan_tanpa_harga`, `harga_janggal` (HPP per satuan pakai > 3× atau < ⅓ dari harga jual gudang/harga beli ÷ isi). `takaran_janggal` kini hanya kemungkinan salah ketik (< 0,05 g/ml, atau < 0,1 untuk satuan hitung).
- Master Bahan: saran satuan (`SATUAN_BAHAN`) dan label lebih jelas.

## Perbaikan data (migrasi `20261217091000_data_resep_lengkap.sql`)
- **Sea Salt**: HPP 17.020/g (salah ketik ×100) → 170,2/g (51.060 per pack 300 g). HPP Butterscotch/Salted Caramel turun ±Rp1.900/cup. Takaran 0,114 g tetap (bagian garam dari adonan cream machiato).
- **Buah Lychee**: satuan pakai `kaleng` → `buah` (1 kaleng = 18 buah, HPP 39.000/18). Stok tidak diubah karena SO barista memang sudah per buah. Resep Lychee Tea 0,05 kaleng → 1 buah.
- Resep baru dari file HPP RUMA seri Hot: Hot Black Coffee, Hot Cappucino, Hot Caramel Latte, Hot Chocolate (Coklat 1,25 pcs ≈ 25 g Powder Chocolate), Hot Kopi Susu Keluarga (Gula Aren = Brown Sugar), Hot Matcha Latte, Hot Mochaccino — semuanya Set Cup Hot.
- Matcha Cookies (file HPP: RK Co n Cream Rp1.600 = 20 g Powder Cookies n Cream, Whipping Rp1.000 ≈ 13 ml), Teh Java (pola Jasmine Tea: 2,5 g teh + 30 ml gula cair), Cup (1 set cup reg), Cappucino/Caramel/KSK Can Series = resep Ice + Set Can Bottle.
- Donat Gula Halus, Croissant, Tumbler 650ml → **titipan** dengan harga produsen 0 (belum diketahui) — muncul di pemeriksaan "Titipan belum ada harga produsen", isi lewat Edit HPP.
- Tidak ada data dihapus; stok/mutasi tidak berubah; transaksi lama tidak dihitung ulang. Semua angka bisa diedit lagi.
