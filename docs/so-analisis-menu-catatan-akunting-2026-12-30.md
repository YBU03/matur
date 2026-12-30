# SO 31 Des, Analisis Menu & Jam, Catatan Harian format akunting, indikator Baru (30 Desember 2026)

Sumber: PDF "Dokumen perbaikan format excel layouting dll" + diskusi 30 Des. Persiapan SO 31 Desember memakai data sistem.

## H1 — Potong susulan stok (sudah dijalankan)
- Penyebab: resep beberapa menu (mis. Dirty Latte, Sunset Coffee Orange) baru diisi 30 Des setelah terjual → transaksi lama tidak memotong bahan. Mesin potong stok POS tidak salah.
- RPC: `stok_belum_terpotong(outlet, dari, sampai)` (baca, guard `boleh_outlet`) dan `potong_susulan_stok(outlet, dari, sampai, kunci)` (Owner/Admin Pusat/Finance, advisory lock, idempoten: transaksi yang sudah punya `mutasi_stok` dilewati). Mutasi jenis `pemakaian`, `ref_id` = transaksi → void/hapus transaksi tetap membalik dengan benar. Log `potong_susulan_stok`.
- Dijalankan 30 Des (kunci `susulan-desember-2026`, 1–30 Des): Kominot 62 transaksi/199 baris/HPP Rp420.538; UHB 49/143/Rp231.919. Atas pilihan pemilik termasuk transaksi sebelum SO 29 Des → SO 31 Des menyesuaikan selisihnya.
- Baris susulan tampil pada tanggal pemotongan (30 Des) di Kartu Stok Harian; waktu transaksi asli tidak diubah (tercatat di keterangan "Susulan POS #… (tgl jam, resep baru diisi)").

## H2 — Pencegahan & cek stok
- `/stok/outlet` tab Kelola & Kartu harian: panel "Penjualan belum memotong stok" (menu & bahan, tombol Potong susulan khusus Owner/Admin Pusat/Finance).
- Editor resep: peringatan bila menu sudah terjual 60 hari terakhir tanpa memotong stok (`menu_belum_terpotong`).
- Kartu Stok Harian: tampilan "📋 Rekap stok awal → akhir (untuk SO)" (awal + masuk − terjual − buang ± SO/koreksi = sisa), Excel sheet "Rekap awal-akhir" (kolom hitung fisik SO + rumus selisih) dan PDF rekap.

## H3 — Analisis Penjualan → 🍽️ Menu & Jam Ramai (`/analisis-penjualan/menu-jam`)
- Akses = Analisis Penjualan (Owner, Admin Pusat, Finance, HRD, Marketing). RPC `analisis_menu_jam` (invoker → `marketing_internal`), HPP hanya untuk Owner/Admin Pusat/Finance/HRD; Marketing tidak menerima HPP.
- Tab Kuantitas per menu (bar 20 teratas, tabel per outlet & varian), Rekap menu per hari (pilih menu/kategori, mis. KSK/seasonal; garis per hari; tabel tanggal × menu + TOTAL), Jam ramai (bar per jam, peta hari × jam, puncak 3 jam, rata-rata per hari, persentase).
- Unduh PDF/Excel dengan grafik (gambar) + tabel. Hari operasional 03.00 WIB, transaksi lunas, outlet tersembunyi tidak ikut.

## H4 — Catatan Harian format akunting
- Tab Tabel default **📋 Rinci (format akunting)** (toggle ▦ Ringkas / Mode Spreadsheet tetap ada): baris tanggal = Full Shift/n Shift + penjualan per kanal; tiap pengeluaran satu baris di kolom kategorinya, judul grup bila >1 item, produk marketing/influencer per penerima, subtotal "Rp …". Lebar penuh, keterangan tidak terpotong, header & tanggal sticky. Helper `src/lib/catatan-rinci.ts`.
- Excel "⬇ Excel (format Ruma)" dan "⬇ Excel (format akunting)" di tab Tabel = file yang sama: sheet **Transaksi** (header hijau bertingkat, Rp, merge, rumus total per tanggal & TOTAL) + sheet **Laporan Keuangan** (rumus ke TOTAL Transaksi). Tampilan Ringkas tetap memakai ekspor tabel lama.
- Tumbler tetap masuk Non Tunai seperti sebelumnya. Angka tidak berubah (sumber `nilaiHari` yang sama).

## H5 — Indikator "Baru"
- `src/lib/yang-baru.ts` (`FITUR_BARU`): titik/label merah "Baru" pada menu samping + tombol "🔔 Yang baru" berisi daftar singkat & tautan. Hilang setelah menu dibuka / "Tandai semua sudah dibaca"; disimpan per perangkat di localStorage (sementara). Tambah butir baru di atas daftar untuk fitur berikutnya.
