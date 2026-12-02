# Perbandingan campaign dan periode fleksibel — 2 Desember 2026

## Alur
- Pilihan campaign berasal dari konfigurasi, bukan terbatas transaksi periode yang sedang dilihat. Daftar aman mengikuti outlet terlihat dan penugasan pengguna. Satu/beberapa/semua campaign, rincian tetap per ID; campaign bernama sama tidak digabung.
- Cakupan Seluruh penjualan / Hanya transaksi campaign pilihan terpisah. Mode sebelum–sesudah selalu seluruh penjualan, sedangkan kontribusi pilihan tetap terpisah. Filter lama `promo` tetap kompatibel.
- `Pakai periode` pada campaign mengisi periode kampanye dan periode sebelumnya dengan durasi kalender sama (1–400 hari). Tombol saran untuk banyak campaign meminta acuan eksplisit; gabungan tidak diam-diam memakai tanggal salah satu campaign. Konfigurasi saat ini, bukan rekonstruksi histori konfigurasi.
- Saran menyalin hari, satu slot jam, satu kanal, serta satu outlet jika dapat ditentukan. Multi-slot/multi-kanal diberi penjelasan agar pengguna meninjau filter. Tidak memodifikasi pengaturan promo.
- Pintasan Minggu lalu vs minggu ini dihitung Senin–Minggu hari operasional WIB. Tanggal tetap bisa kustom lintas bulan/tahun. Pesan benturan menyebut rentang yang terbaca dan batas akhir yang disarankan.
- Samakan hari yang sudah lengkap memotong kedua rentang sesuai jumlah hari terpilih yang tersedia; mengecualikan hari operasional berjalan.
- Periode diminta boleh melampaui hari ini. RPC membatasi data dan pembagi rata-rata sampai hari operasional sekarang, mengirim tanggal efektif dan penanda belum selesai. Grafik tidak menggambar tanggal mendatang sebagai penjualan nol, termasuk rentang yang seluruhnya di masa depan. Hari berjalan tetap diberi keterangan parsial; tombol hari lengkap tersedia.
- Ringkasan gabungan/rincian campaign: transaksi, kotor, diskon promo, total bayar, item seluruh keranjang. Menu di dalam transaksi terpisah; tidak mengklaim semua item sebagai cup promo. Impor tanpa rincian menu tidak ditebak. Campaign dipilih tanpa pemakaian tampil nol.
- PDF/Excel memuat konteks campaign/periode efektif, rincian kontribusi terpisah dan menu. Export semua transaksi tetap memakai sidik konsistensi dan halaman lengkap. Tidak menyimpan file laporan di server.

## Data dan akses
Migration `20261202033050_analisis_campaign_periode.sql` mengganti implementasi privat `marketing_internal.analisis_penjualan(jsonb)`, mempertahankan guard aktif/peran, penugasan outlet, outlet visible, wrapper invoker dan grants lama. Tambahan field opsional; frontend lama tetap berjalan. Tidak ada update transaksi, nominal, stok, jurnal atau setoran. Satu snapshot campaign per transaksi dan filter array tidak membuat join pengganda.

## Verifikasi
- 10 tes periode/visual/campaign: lintas bulan, lintas tahun, durasi14hari, minggu kalender, input tanggal kosong saat diedit, hari lengkap, pemisahan ID bernama sama dan nol.
- Browser fixture: 23–28Nov vs30Nov–5Des diterima, durasi14hari, pintasan mingguan, hari lengkap, multi campaign, alert benturan, filter tab independen, PDF/Excel dan1440/800/390 tanpa overflow/errorJS. PDF31halaman dirender, termasuk ringkasan dan rincian campaign/menu.
- Baca produksi Finance: contoh07–10WIB menghasilkan sesudah25transaksi/bersih860.600, sama dengan sum transaksi sumber saat pengecekan; sebelum47transaksi/bersih1.708.000. Tanggal efektif2Des,3hari, bukan6hari. Angka dinamis, bukan koreksi data.
- Marketing: gabungan NGOPAG/PulangLagi22transaksi sama dengan11+11 meskipun ID input duplikat. Pemantau ditolak, anon tanpa EXECUTE. Rentang4–5Des menghasilkan0hari/0transaksi/nulltanggalefektif.
- Advisor keamanan/performa/health dibanding sebelum–sesudah: kategori dan jumlah sama; tidak menambah temuan.
- Fixture dan pengecualian middleware dilepas sebelum build/release; POS tidak disentuh.
