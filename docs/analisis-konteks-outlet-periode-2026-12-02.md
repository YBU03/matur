# Identitas outlet dan periode pada analisis — 2 Desember 2026

- Layar perbandingan: nama outlet/gabungan dan dua kartu cakupan pada ringkasan serta langsung di atas tabel. Kolom angka menyebut label dan rentang tanggal lengkap, termasuk tahun.
- Cakupan dari paket hasil yang diterapkan, bukan filter draft: outlet, tanggal diminta, tanggal tersedia, hari dihitung/hari pilihan, jam WIB, kanal, cakupan seluruh penjualan/campaign, dan campaign rincian. Periode belum selesai dibedakan eksplisit.
- Semua outlet: diberi label Gabungan outlet dan daftar outlet yang termasuk cakupan akses/query, bukan ditebak dari baris halaman pertama. Outlet dipilih: nama dicocokkan dengan ID hasil RPC.
- PDF: halaman Cakupan laporan penuh; tabel perbandingan mencantumkan outlet dan tanggal kolom. Setiap halaman, termasuk tabel transaksi lanjutan, membawa footer outlet dan tanggal A/B. Nama gabungan panjang memakai rujukan ke daftar lengkap di Cakupan laporan. Margin tabel menyisakan ruang footer.
- Excel: setiap sheet berisi konteks outlet/periode; sheet Perbandingan A-B memuat konteks masing-masing dan header tanggal dengan pembungkusan teks/tinggi baris. Rincian dan angka tetap lengkap.
- Tidak ada perubahan DB/RPC/filter/nominal/transaksi/checkout. Hanya label, tata letak dan metadata ekspor.

Verifikasi: TypeScript; browser fixture satu/gabungan outlet, periode selesai/belum selesai,1440/800/390 tanpa error/overflow; PDF51halaman diperiksa dan seluruh halaman memuat footer outlet/rentang; render halaman1/7/51. Excel seluruh sheet mengandung nama outlet, header periode terbungkus,513baris/bersih17.955.000 tetap. Fixture/middleware dipulihkan sebelum release. Build lokal mengalami keterbatasan memori mesin bersama; build final diverifikasi melalui deployment Vercel exact SHA.
