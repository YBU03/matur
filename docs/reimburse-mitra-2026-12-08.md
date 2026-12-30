# Reimburse mitra dalam laporan bulanan

Input: Laporan Keuangan → pilih outlet/bulan → Periksa Internal → Reimburse belanja mitra.
Tambah tanggal, keperluan, nominal rupiah, kategori operasional, dan penerima transfer.
Tanggal harus dalam bulan laporan. Setiap baris memiliki UUID agar penyimpanan draft tidak menambah baris kedua.

- Biaya baru otomatis masuk beban operasional sebelum perhitungan bagi hasil.
- Centang **Sudah masuk biaya operasional laporan ini** jika biaya sudah termasuk di kategori itu. Nominal kategori harus mencukupi rincian reimburse. Operator tetap perlu mencocokkan nota agar belanja yang sama tidak dimasukkan dua kali.
- Untuk sumber manual, biaya dan pembagian dari sumber tetap mengikuti isian akunting. Sesuaikan biaya/bagi hasil terlebih dahulu dan tandai sudah tercatat; fitur tidak mengubah pembagian manual secara diam-diam.
- Reimburse menambah nominal penerima transfer yang dipilih, tidak mengurangi laci POS. Tidak membuat transaksi/pengeluaran harian baru.
- PDF, Excel, pratinjau dan laporan resmi menyertakan setiap baris dan totalnya. Pembayaran & Pembahasan Laporan memisahkan hak sebelum reimburse, reimburse, total transfer, serta status pembayaran yang sudah ada.
- Pembayaran tetap lewat pencatatan pembayaran laporan yang ada (termasuk bukti transfer), bukan membuat biaya kedua. Nominal awal pembayaran diisi sisa hak gabungan; dapat disesuaikan untuk pembayaran sebagian.
- Rincian yang sudah memiliki pembayaran pada laporan resmi dilindungi dari revisi. Rekonsiliasi/cancel catatan pembayaran sebelum menerbitkan revisi agar tidak memakai pembayaran lama untuk hak yang berbeda.
- Snapshot reimburse tidak disalin ke bulan berikutnya. BEP tidak menganggap pengembalian talangan sebagai hasil investasi.

Penyimpanan: `laporan_internal.isian.reimburse` dan `.snapshot.reimburse`; publikasi menyalin ke `laporan_bulanan.reimburse`. Trigger privat memvalidasi bulan, nominal bulat, ID unik, penerima dan cakupan biaya; audit mencatat aktor serta rincian sebelum/sesudah. Akses laporan tetap mengikuti RLS yang ada. Sampel November/Desember dari percakapan tidak diinput karena outlet dan beberapa tanggal belum pasti.

Validasi: uji input DOM, hitungan tanpa biaya ganda, restore draft, SQL publikasi/revisi/audit/akses/pembayaran, BEP, dan keluaran PDF/Excel. PDF contoh hanya data simulasi dan sudah dirender untuk pemeriksaan tata letak.
