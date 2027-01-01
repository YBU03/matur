# Aturan kerja

- Setiap permintaan baru dari pemilik proyek: **diskusikan dulu** (usulan, pertanyaan, dampak) dan jangan mengubah kode aplikasi, database, atau migrasi.
- Setelah diskusi selesai, berikan **overview daftar pekerjaan dan dampaknya** sebelum menunggu persetujuan Gas.
- Baru eksekusi kode setelah pemilik proyek bilang **"gas"** (atau persetujuan yang sama jelasnya) untuk usulan tersebut.
- Komunikasi dalam Bahasa Indonesia dan beri laporan singkat di akhir setiap pekerjaan.
- Setelah "gas": kerjakan sampai tuntas (tes, commit, push) **dan langsung deploy ke produksi** (Hostinger website `matoer.id`, auto-deploy dari push), pastikan build terakhir di Hostinger adalah commit terbaru dan statusnya `completed` sebelum melapor.

# Peta project (ringkas — baca ini dulu, hindari menelusuri ulang)

**Matoer**: sistem coffeeshop terpadu CV. Hazna Berkah Indonesia (Ruma Kopi). Next.js 15 App Router + React 19 + Tailwind v4 + **MariaDB Hostinger** `u382922861_matoer` (sejak 2 Jan 2027 06.50 WIB; Supabase `qocejvxjfrmlpnejtcwh` hanya arsip, tidak ditulis lagi — baca `docs/migrasi-database-hostinger-2027-01-02.md`). Produksi: matoer.id di **Hostinger** (website `matoer.id`, akun `u382922861`, Git auto-deploy branch `ccr-2427af56-yvuskv`) sejak 13 Des 2026; Vercel project `matoer` hanya cadangan rollback s.d. 17 Des. Baca `docs/migrasi-hosting-hostinger-2026-12-13.md`.

## Folder penting
- `src/app/(app)/` — dashboard admin/manajemen. `dashboard/` (Beranda per peran: `page.tsx`, `sales.tsx` = SalesDashboard/SalesView, `filters.tsx`, `omzet-hari-ini.tsx`), `dashboard-pos/` (POS lengkap Owner/Admin Pusat), `pantau-pos/` (Pemantau POS), `portal/` (Mitra), `gudang/`, `proyek/`, `laporan*/`, `pengaturan/`, `master/[tabel]` (master data generik).
- `src/app/karyawan/` — Ruang Karyawan (HP kasir/barista): absen, jadwal, izin, slip, profil (wajib lengkap → redirect ke `/karyawan/profil`).
- `src/app/kasir/` & `src/app/pos/` — aplikasi POS (tablet outlet, antrean, struk, kas shift).
- `src/lib/` — `roles.ts` (peran & menu), `session.ts` (getSession, peran aktif via cookie), `*-actions.ts` (server actions), `dashboard-navigation.ts`.
- `src/components/` — `ui-halaman.tsx` (HeaderHalaman, Kartu, KartuAngka, Badge, tabel), `charts.tsx`, `kartu-omzet.tsx`, `lipat-hp.tsx`, `lonceng*.tsx`, `app-shell.tsx`.
- `src/lib/mysql/` — adaptor MariaDB: klien pengganti supabase-js, `auth.ts`, `akses.ts` (pengganti RLS `boleh_outlet`/`punya_peran`), `rpc/index.ts` (semua RPC di TypeScript), `siaran.ts`, `tugas.ts`, `berkas/`. Kode aplikasi tetap memanggil `.from()/.rpc()` seperti dulu.
- `database/mysql/schema/` — skema MariaDB; perubahan skema baru = file SQL baru di sini, diterapkan via SSH. `supabase/migrations/` hanya riwayat (jangan diterapkan).

## Peran
owner, admin_pusat, finance, hrd, admin_gudang, manajer_area, spv, kasir, barista, mitra, pic, pemantau_pos, tablet (tersembunyi). Owner & Admin Pusat = `isAdminDashboardRole`.

## RPC penting
`ringkasan_penjualan`, `omzet_hari_ini`, `pantau_pos`/`pantau_pos_periode`, `buat_transaksi`, `kas_tertinggal`/`tutup_kas_otomatis`, `stok_realtime`, `profil_kurang`, `buat_pengguna`/`setujui_pengguna`.

## Cek & deploy
- Cek: `rm -rf .next; npx tsc --noEmit -p .; npx eslint src --quiet; npx vitest run --maxWorkers=1; npm run build`.
- Uji tampilan: halaman sementara `src/app/zz` + tambah `zz|` di matcher `src/middleware.ts`, dev port 3005, Playwright `executablePath: /opt/pw-browsers/chromium`. Hapus sebelum commit.
- DB produksi: MariaDB via SSH Hostinger (`hosting_ssh_enable` → `hosting_shell_run` klien `mysql` dengan `--defaults-extra-file` sementara dari `~/.matoer-env-cadangan` → `hosting_ssh_disable`). Supabase MCP BUKAN data produksi lagi. Deploy: push → Hostinger auto-build; pantau lewat Hostinger MCP `hosting_get-deployment` (domain `matoer.id`) sampai commit terbaru `completed`, lalu cek `https://www.matoer.id/login` 200. DNS juga di Hostinger: membuat situs/domain baru di Hostinger bisa mengubah DNS otomatis — cek zona sesudahnya. Rahasia (PIN_PEPPER, VAPID, PUSH_SECRET, BNI) di tabel `rahasia_app` (AES, kunci env `MATOER_KUNCI_RAHASIA`) + env Hostinger, bukan Git. Env Hostinger API = ganti total: kirim semua kunci sekaligus. Pengunci darurat: env `MATOER_KUNCI_TULIS=1`.
- **Setelah SETIAP deploy** (pesan pemilik 13 Des 2026): jangan hanya cek fitur yang diubah. Jalankan `./scripts/cek-produksi.sh` (login, POS, pengalihan masuk, API transaksi POS, push, BNI) dan cek data transaksi terbaru; semua harus OK sebelum melapor. Fitur yang dirombak (mis. realtime) dicek juga di alur yang memakainya (POS, antrean, dashboard). Di Hostinger `req.url` = alamat internal `0.0.0.0:3000`: jangan bentuk URL absolut darinya (pakai `src/lib/url-publik.ts`).
- Git: merge (bukan rebase/force). Hemat token: satu topik per sesi; baca potongan file, jangan ulang baca.

## POS aktif (26 Oktober 2026)

Login akun outlet langsung masuk POS lengkap. Atas permintaan pemilik, pengunci shift/absensi/PIC/perangkat tunggal/testing/presentasi sudah dilepas. Baca `docs/pos-login-langsung.md` sebelum menyentuh POS. Jangan mengaktifkan skema pengunci lama tanpa diskusi dan persetujuan baru. Histori dan login/kewenangan outlet tetap dijaga.

## Alur shift opsional yang disetujui (26 Oktober 2026)

Pemilik telah menyetujui alur baru, terpisah dari pengunci lama. Default semua outlet tetap langsung; switch **Alur Shift** per outlet tersedia untuk Owner/Admin Pusat/HRD/Admin Gudang sesuai kewenangan. Berlaku kas berikutnya; PIN bersama outlet, pemilihan staf terjadwal/pengganti, modal sekali, hitung fisik dan serah terima, laporan harian. Baca `docs/pos-alur-shift-opsional.md`. Jangan aktifkan otomatis atau menghapus riwayat pelatihan.

## Gudang (27 Oktober 2026)

Harga jual langsung di Stok Gudang; menu `/gudang/opname` dan `/gudang/laba-rugi`; template kiriman dengan empat kotak tanda tangan dan pengaturan kertas/NCR/tiga salinan. Baca `docs/gudang-revisi-2026-10-27.md`. HPP kiriman/pergerakan baru dibekukan; data lama tanpa HPP ditandai belum lengkap, jangan diganti harga sekarang. Opname hanya gudang dan finalisasi memeriksa snapshot stok. Draft POS/PIN sebelumnya tetap terpisah.

Pengaturan logo/alamat khusus dokumen Gudang: /gudang/pengaturan-dokumen, bucket privat dokumen-gudang. Penyesuaian invoice tersimpan terpisah, hanya setelah penerimaan selesai, ikut PDF/laporan sekali per invoice. Baca docs/gudang-revisi-2026-10-27.md.

Editor dokumen Gudang 28 Oktober: /gudang/kiriman/[id]/dokumen, Kontak Outlet dan Arsip Dokumen. Baca docs/gudang-dokumen-editor-2026-10-28.md. Hapus dokumen hanya arsip metadata, jangan membatalkan stok. Pajak invoice tidak masuk laba.

SO outlet/Additional/Pengeluaran POS 28 Oktober: baca `docs/pos-so-additional-pengeluaran-2026-10-28.md`. SO karyawan di `/karyawan/stok/opname`, tablet `/kasir/stok/opname`; RPC baru idempoten, snapshot SO parsial mencakup seluruh stok. Tidak mengubah switch alur shift atau izin global tablet.

Menu Kemasan/Gula/Extra 28 Oktober: editor `/menu-varian/[id]`, kemasan = anak menu (`induk_id`), varian disinkronkan ke semua kemasan, mesin transaksi tidak diubah. Baca `docs/menu-kemasan-varian-2026-10-28.md`.

Jadwal harian 29 Oktober: baca `docs/jadwal-editor-harian-2026-10-29.md`. Jam khusus memakai shift anak non-template yang terikat satu penugasan; jangan ikutkan anak shift ke generator/template aktif. Jadwal/shift yang sudah dipakai absensi dilindungi, agar riwayat gaji tidak berubah.

Accounting 30 Oktober: baca `docs/accounting-operasional-2026-10-30.md`. Belanja langsung mencatat biaya sekali lalu penerimaan barista menambah stok; jangan membuat kiriman/biaya kedua. Revisi aktual kas final khusus Owner/Admin Pusat/Finance dengan audit; jangan membuka ulang kas atau mengubah transaksi. Rekap titipan rentang terpisah dari perhitungan HPP bulanan.

Gudang Pergerakan & Smart Forecast 1 November: `/gudang/pergerakan`, RPC baca `pergerakan_stok_gudang`/`forecast_stok`, buffer di `pengaturan_gudang`. Baca `docs/gudang-pergerakan-forecast-2026-11-01.md`.

Aplikasi Android Matoer POS 1 November: folder `android/` (WebView matoer.id/pos + printer SPP/BLE via `window.MatoerAndroid`), APK otomatis lewat `.github/workflows/android-apk.yml` (artefak MatoerPOS-apk). Kunci tanda tangan TIDAK di repo (GitHub Secrets / `android/keystore.properties` lokal). Panduan: `docs/android-pos-panduan.md`. Server tidak bisa mengunduh Android SDK; verifikasi build lewat GitHub Actions.

Tampilan HRD 1 November: Jadwal Bulanan/Mingguan, popup foto absen, grafik Absensi/Persetujuan. Baca `docs/hrd-tampilan-2026-11-01.md`. Hanya tampilan; aksi jadwal tetap lewat `kartuHari`.

POS di HP 1 November: bar keranjang mengambang + lembar bawah (hanya tampilan, `aside` keranjang sama). Baca `docs/pos-hp-keranjang-2026-11-01.md`.

Struk POS 2 November: format kasir Ruma + `/pengaturan/struk` (tabel `struk_outlet`, RPC `atur_struk_outlet`). Baca `docs/pos-struk-2026-11-02.md`.

HRD kelola menu & laporan 2 November: HRD boleh kelola menu/harga/varian/resep/HPP + Laporan POS lengkap + kartu omzet. Baca `docs/hrd-menu-laporan-2026-11-02.md`.

Void langsung POS 2 November: void tanpa PIN (alasan+nama wajib, switch per outlet `void_wajib_pin`), laporan void per orang, popup struk tutup otomatis. Baca `docs/pos-void-langsung-2026-11-02.md`.

Visibilitas Dashboard POS 2 November: switch Owner/Admin Pusat pada `/master/outlet`, kolom `tampil_dashboard_pos`; Demo OFF, Kominot/UHB ON. Hanya tampilan/agregat dashboard, bukan status/login/penghapusan transaksi. Riwayat eksplisit tetap tersedia; Laporan POS memiliki checkbox sertakan outlet tersembunyi. Baca `docs/outlet-dashboard-pos-2026-11-02.md` sebelum mengubah agregat/filter.

Hari operasional 3 November: tutup buku 03.00 WIB (`tgl_op`/`awal_op`, `src/lib/hari-operasional.ts`) untuk omzet & laporan penjualan. Baca `docs/hari-operasional-2026-11-03.md`.

Laporan internal & jadwal Mitra 3 November: baca `docs/laporan-internal-jadwal-mitra-2026-11-03.md`. Draft di `laporan_internal`, angka resmi tetap `laporan_bulanan`; akses Mitra wajib persetujuan + waktu buka. Jangan menyimpan draft di tabel resmi atau menerbitkan impor otomatis.

Gateway BNI 3 November: baca `docs/bni-gateway-matoer-2026-11-03.md`. Get Token/public key/callback di `/api/integrasi/bni/`, Edge `matoer-bni` dengan autentikasi mandiri. Inbox privat, belum rekonsiliasi/lunas POS; jangan menandai transaksi dibayar hanya dari penerimaan callback. Rahasia hanya `rahasia_app`/env, tidak di Git; sejak 2 Jan 2027 route BNI diproses lokal (`bniLokal`), bukan Edge.

UX dialog & tablet 3 November: pakai `tanya/minta/kabar` dari `src/components/dialog-tanya.tsx`, bukan confirm/prompt/alert. Baca `docs/ux-dialog-tablet-2026-11-03.md`.

Tong sampah & koreksi penjualan 4 November: `hapus_transaksi`/`pulihkan_transaksi`/`koreksi_transaksi`, status `dihapus`, rekap kas per tanggal shift. Baca `docs/penjualan-sampah-koreksi-2026-11-04.md`.

Catatan Harian Excel & perbaikan akunting 5 November: baca `docs/akunting-catatan-harian-tabel-2026-11-05.md`. Catatan Harian tetap per kanal (jangan per metode), penyesuaian = delta, pengeluaran kas final hanya lewat `koreksi_biaya_final`.

POS pengeluaran & setoran 6 November: riwayat 7 hari + kunci nominal kas final di POS, pengeluaran & rekap setoran per hari operasional. Lihat bagian akhir `docs/akunting-catatan-harian-tabel-2026-11-05.md`.

Rincian per metode & titipan per barang 6 November: Catatan Harian per metode bayar mulai 5 Nov (tumbler = wadah, info), barang titipan pcs/gram + isi menu. Lihat bagian akhir `docs/akunting-catatan-harian-tabel-2026-11-05.md`.

POS tampilan 7 November: kartu menu ringkas, kategori 1 baris, panel keranjang, tab ikon, kartu omzet hari ini, layar koneksi lambat, dashboard sesi habis → login. Hanya tampilan. Baca `docs/pos-tampilan-2026-11-07.md`.

Draft pekerjaan tertunda 9 November: akun karyawan/PIN/password, Outlet Demo nonaktif, pop-up terima kasih shift, grafik Mitra, dll. Baca `docs/draft-pekerjaan-tertunda-2026-11-09.md` sebelum mengerjakan; tiap butir menunggu "gas".

Promo & Diskon POS 18 November: `/promo` untuk Owner/Admin Pusat/Admin Gudang/HRD, SPV satu outlet sendiri, Finance laporan pemakaian. Pilih outlet, periode/jam WIB, menu/varian, persen/potongan/harga akhir, kuota per menu/gabungan dan per outlet/lintas outlet. Promo online memakai reservasi maksimal 15 menit sebelum QR; tidak masuk antrean offline. Nama/aturan/harga dibekukan, diskon laporan sudah termasuk promo sekali; void/hapus mengembalikan kuota. Baca `docs/promo-diskon-pos-2026-11-18.md`.

Subsidi & marketing 18 November: `/promo` mendukung Gratis dengan subsidi/nama penanggung dan pencarian menu ketik. `/subsidi-promo` khusus Owner/Admin Pusat/Finance: rekap diskon biasa+subsidi, edit tagihan dengan alasan/versi, pelunasan bertahap, bukti privat, pembatalan/pengembalian dan audit. Gratis total Rp0 tanpa pembayaran pelanggan palsu; stok/HPP tetap jalan. Diskon sudah mengurangi POS, jangan catat biaya kedua atau penjualan kedua saat pelunasan. Baca `docs/subsidi-marketing-2026-11-18.md`.

## Voucher per transaksi (18 November 2026)

Lihat `docs/voucher-per-transaksi-2026-11-18.md`. Voucher nominal dipotong sekali per transaksi; promo per-item/harga akhir tetap tersedia. Sambas Rp15.000 sekali, minimum Rp15.001 yang dapat diedit.

Koreksi Penjualan Akunting 18 November: `/koreksi-penjualan` untuk Owner/Admin Pusat/Finance, pratinjau wajib, tambah/edit/hapus/pulihkan dengan alasan, sidik dan idempotensi. Tanggal/shift asli, setoran aktual tetap, delta stok memperhatikan SO. Metadata `koreksi_penjualan` terpisah dari impor PDF. Penjualan susulan Kominot 17 Nov Rp227.000 sudah masuk, tiga rekap per pembayaran; selisih kas aktual masih perlu bukti. Kartu kas kini memakai dasar shift yang sama. Baca `docs/koreksi-penjualan-2026-11-18.md`.

Promo lanjutan 18–19 November: hari tertentu + slot jam fleksibel (kolom `slot`/`hari`, `promo_internal.akhir_slot`), kotak timer & kuota di kasir (`kotak-promo-kasir.tsx`), laporan jam kuota habis, form Harga normal → Potongan → Harga akhir, harga coret di keranjang, dan menu Mitra **Campaign & Promo** (`/portal/promo`, RPC baca `promo_mitra`). Baca bagian akhir `docs/promo-diskon-pos-2026-11-18.md`.

Support Outlet 19 November: Mitra `/portal/support-outlet`; Owner/Admin Pusat CRUD di `/pengaturan/support-outlet`, nomor langsung ke WhatsApp dan tombol Telepon, urutan/aktif/nonaktif, hapus arsip dan audit. Tabel `support_outlet` dilindungi RLS; tidak menambah polling. Baca `docs/support-outlet-2026-11-19.md`.

Catatan Harian 20 November: tanggal aktivitas kas (`rekonsiliasi_internal.tanggal_sesi`), RPC `sesi_catatan_harian`, ringkasan harian terpisah dari seluruh shift, dan input pengeluaran wajib terhubung bila laci. Baca `docs/catatan-harian-shift-2026-11-20.md`. Tidak mengubah setoran aktual atau timestamp transaksi; jangan kembali mengelompokkan hanya berdasarkan tanggal buka kas.

Laporan sumber resmi 21 November: baca `docs/laporan-oktober-terbit-2026-11-21.md`. Nominal resmi numeric mempertahankan desimal; sumber_excel hanya dipilih di detail, bukan agregat BEP. Publikasi tetap melalui persetujuan+jadwal, satu outlet/periode sekali.

Kelola Stok Outlet21November: `/stok/outlet`, baca `docs/kelola-stok-outlet-2026-11-21.md`. Minimum/aktif per outlet, koreksi/waste berpagar stok terbaru+idempotency, restock ke draft Kiriman existing, transfer baru bergerak setelah diterima tujuan. Laporan penggunaan kuantitas (bukan biaya baru) memakai hari operasional, void/waste/SO terpisah dan PDF/XLSX lengkap. Nonaktif tidak menghapus resep/SO/riwayat lama.

Komparasi Dashboard POS 22 November: tab ⚔️ Komparasi di `/dashboard-pos?tab=komparasi` (antar outlet atau antar periode), hanya baca `ringkasan_penjualan`, outlet tersembunyi tidak ikut. Baca `docs/komparasi-dashboard-pos-2026-11-22.md`.

Brand & katalog 23 November: `/pengaturan/usaha`, `/master/brand`, baca `docs/brand-katalog-outlet-2026-11-23.md`. Outlet baru katalog mandiri kosong; existing tetap bersama lama. Salin graph menu/kemasan/varian/resep/HPP/titipan dengan ID baru, bukan stok/uang/promo. `menu.outlet_id` immutable, katalog POS dipilih outlet dan checkout memeriksa ulang. Jangan otomatis memigrasikan katalog outlet yang punya transaksi atau mengubah pengunci POS.

Rekap/Pembayaran/Meeting 24 November: baca `docs/laporan-pembayaran-meeting-2026-11-24.md`. `/laporan/rekap`, `/laporan/[id]/tindak-lanjut`, `/meeting-laporan`; bucket privat bukti. Alokasi pada laporan bukan pembayaran aktual; status awal Belum tercatat, jangan otomatis dianggap lunas atau membuat biaya kedua. Pembulatan eksplisit ≤Rp1/hak, sumber tetap. Meeting perlu persetujuan pihak penerima, peserta terikat laporan, notifikasi in-app. Dedup BEP berdasarkan posisi baris sumber, bukan jumlah uang atau fuzzy nama semata.

Koreksi template Oktober & BEP per outlet 24 November: semua laporan termasuk impor Excel memakai LaporanDokumen + helper laporan-tampilan untuk layar/PDF; arsip menjadi lampiran, Excel sumber tetap asli. Query BEP dibatasi outlet di server. Baca docs/laporan-oktober-template-bep-2026-11-24.md.

Semua jalur Oktober & kembali 24 November: proyeksi sumber juga memakai LaporanDokumen; toolbar kembali sticky sebelum panel pembayaran, Versi resmi navigasi dokumen penuh, opsi PDF lampiran dihapus. Baca docs/laporan-oktober-semua-jalur-2026-11-24.md.

Penjelasan margin 24 November: klik margin ⓘ pada rekap untuk diagnosis pembulatan, PDF/Excel rekap menyertakan rinciannya. Hanya tampilan, bukan perubahan laba/jurnal. Baca docs/penjelasan-margin-2026-11-24.md.

Telusuri selisih & modal Rp0 24 November: diagnosis dari shift dan ringkasan harian, revisi aktual inline/riwayat, rentang koreksi penjualan mengikuti aktivitas shift, pilihan Tanpa modal di POS. Baca docs/telusuri-selisih-kas-2026-11-24.md. Koreksi khusus UHB 22 November terdokumentasi; jangan menolkan selisih tanpa membetulkan sumber.

Marketing Matoer 25 November: role `marketing` global dengan `/pantau-pos`, `/promo`, `/marketing/shift` hari ini (hanya jadwal terbit/nama/jabatan/jam). Tidak membuka HPP/keuangan atau mengubah Tamu Matur. Katalog/jadwal melalui RPC invoker + implementasi privat; master biaya mentah ditutup untuk Marketing-only. Baca docs/marketing-matoer-2026-11-25.md.

Coffee Series 26 November: kategori produk terpisah dari `menu.penyajian` dan `jenis_kemasan`, graph `kemasan` existing tetap. Filter/pratinjau promo menghasilkan daftar ID eksplisit, bukan scope kategori dinamis. Klik kategori POS menampilkan menu, kategori kosong disembunyikan. Pemetaan shared RUMA 18 kopi + 12 nonkopi menjaga harga/resep/riwayat/promo. Baca docs/coffee-series-2026-11-26.md.

NGOPAG 26 November: promo memiliki batas_diskon opsional sekali per transaksi, dasar_minimum menu/keranjang dan kanal_ids. Default promo lama tidak berubah, perubahan constraint melepas quote lama, snapshot menyimpan hitungan sebelum batas. NGOPAG Kominot diperbaiki maksimal Rp5.000/minimum keranjang Rp25.000/kanal langsung+Ruma App, periode 30 Nov–31 Des dan NONAKTIF tetap. Ruma App hanya pencatatan, bukan integrasi website lain. Baca docs/ngopag-2026-11-26.md.

POS adaptif 27 November: dua kolom berdasarkan ruang browser dengan scroll menu/pesanan terpisah, total/metode/Bayar tetap terlihat. HP tetap Lihat & Bayar; resize mempertahankan state, tidak menambahkan reload/polling atau mengubah checkout/shift. Baca docs/pos-adaptive-2026-11-27.md.

Arsip promo 27 November: Hapus/Arsipkan dengan konfirmasi dan tab Arsip; pulihkan selalu nonaktif, tidak menghapus histori/akunting. RPC versioned + scope edit yang sama, melepas quote belum dibayar dengan lock promo. Baca docs/promo-archive-2026-11-27.md.

Kontak Mitra laporan 28 November: Owner/Admin/Finance menghubungi mitra sesuai outlet laporan via WhatsApp; pilih penerima jika banyak, master nomor terbaru/fallback akun, tanpa kirim otomatis/status berubah. RPC privat hanya proyeksi kontak, tidak memperluas RLS pengguna. Baca docs/laporan-kontak-mitra-2026-11-28.md.

Performa Promo 30 November: tab Transaksi/Performa Campaign/Rincian Menu di `/promo`, filter bersama dan PDF/Excel. RPC baca `performa_promo`, snapshot harga/aturan, alokasi cap/voucher rupiah tanpa biaya kedua; target kuota diberi label konfigurasi saat ini, bukan target historis. Baca docs/promo-performa-2026-11-30.md.

Voucher Pulang Lagi 1 Desember: `/promo` tombol semua menu/varian (daftar ID saat ini), validasi form sebelum aktivasi/simpan, error pada footer sticky. Voucher kasir Kominot Rp5.000/minimum keranjang Rp35.000, 30 Nov–7 Des, 48 menu; baca docs/voucher-pulang-lagi-2026-12-01.md. Mesin/jurnal tetap, menu baru perlu dipilih lagi.

Optimasi dashboard & laporan 2 Desember: `/dashboard`, `/dashboard-pos`, `/pantau-pos` memakai `DashboardLive` + sidik RLS, bukan refresh interval seluruh halaman. Penjualan/Pergerakan Barang lewat RPC rincian bertahap dan revisi konsisten, ekspor lengkap. Baca `docs/optimasi-dashboard-laporan-2026-12-02.md`; jangan memasang refresh otomatis pada form akunting atau checkout POS.

Loading Akunting 4 Desember: `src/components/memuat.tsx` (Link spinner, PenandaMemuat/usePindah, loading.tsx/error.tsx Coba lagi) di rute Akunting; `rekap_harian` SECURITY DEFINER + guard `boleh_outlet`, hasil identik, ±10× lebih cepat. Jangan tampilkan angka parsial bila sumber gagal. Baca `docs/akunting-loading-cepat-2026-12-04.md`.

Realtime Broadcast 13 Desember: `postgres_changes` diganti siaran trigger `siar_perubahan` + `src/lib/siaran.ts` (topik privat `t:<tabel>[:outlet|:pengguna|:id]`), publikasi `supabase_realtime` kosong. Jangan pakai postgres_changes lagi. Baca `docs/realtime-broadcast-2026-12-13.md`. Sejak 2 Jan 2027 siaran lewat `src/lib/mysql/siaran.ts` (SSE `/api/siaran`, topik sama).

Laporan UHB November & rumus label 15 Desember: laporan resmi UHB Nov terbit dari Excel pemilik; `hitung()` membaca total arsip Excel menurut label baris, bukan alamat sel tetap. Proyeksi bulan pertama (persediaan awal 0/HPP minus) masih menunggu gas. Baca `docs/laporan-uhb-november-2026-12-15.md`.

Laporan sinkron Catatan Harian 15 Desember: pendapatan Proyeksi = TOTAL Catatan Harian per kolom (rumus lama hanya pembanding), pemeriksaan & blokir terbit (persediaan awal 0, HPP minus, beda sinkron draft otomatis) di layar+server, Mode Spreadsheet Jspreadsheet di Catatan Harian (sel POS terkunci, simpan lewat koreksi delta), ekspor Excel 2 sheet berumus. Baca `docs/laporan-sinkron-catatan-harian-2026-12-15.md`.

Stok/titipan/spreadsheet 16 Desember: titipan tab Per tanggal + hitung fisik tanggal bebas (`pergerakan_titipan_harian`), Kartu Stok Harian & panel Pemeriksaan resep di `/stok/outlet` (`kartu_stok_harian`, `cek_resep_menu`), rumus ala Excel + kolom bantu di Mode Spreadsheet (`lembar_bantu_harian`, angka resmi tetap delta). Resep HOT/Matcha Cookies/Cup dll. menunggu SOP takaran. Baca `docs/stok-titipan-spreadsheet-2026-12-16.md`.

Resep satuan fleksibel 17 Desember: editor resep menerima gram/kg/ml/liter/sdm/pcs/pack (konversi `src/lib/satuan-takaran.ts`), takaran tetap disimpan satuan pakai + `resep.satuan_tampil` hanya tampilan; Akunting "Resep & HPP Menu" (`/hpp-menu?resep=`), panel Pemeriksaan resep + RPC `jadikan_titipan`. Data: Sea Salt 170,2/g, Lychee per buah, resep HOT/Can/Matcha Cookies/Teh Java/Cup dari file HPP RUMA, Donat/Croissant/Tumbler titipan (harga produsen 0, perlu diisi). Baca `docs/resep-satuan-fleksibel-2026-12-17.md`.

Stok Masuk–Keluar/Titipan/Menu per outlet/Mode Hemat 21 Desember: `/stok-masuk-keluar` (SO mesin lama, koreksi/waste pusat), `keluarkan_titipan` (Tumbler diarsipkan), `menu.outlet_ids` (null=semua, satu menu, guard katalog+checkout), Mode Hemat (`src/lib/mode-hemat.ts`, setelan `perusahaan.mode_hemat` di `/pengaturan/pos`) dan banner versi `/api/versi`. Poller baru wajib cek `sedangTidur()`. Baca `docs/stok-titipan-menu-outlet-hemat-2026-12-21.md`.

Daftar Barang/Posisi/Keluar otomatis 22 Desember: bahan urut PDF 1–37 (`bahan.urutan`, `bahan.kelompok`), satuan PDF (nama tetap), tab Daftar Barang + RPC `daftar_barang_aksi` (ubah satuan = konversi sekali), filter Terapkan; `jadwal_shift.posisi` + `outlet.posisi_jadwal`; keluar otomatis admin (`mode_hemat.keluar_menit`, `bebasKeluar()` untuk POS); pita versi hanya saat Server Action ditolak (versi = commit). Baca `docs/daftar-barang-posisi-keluar-otomatis-2026-12-22.md`.

SO/Analisis Menu & Jam/Catatan akunting 30 Desember: potong susulan stok (`stok_belum_terpotong`/`potong_susulan_stok`, idempoten, sudah dijalankan 1–30 Des: Kominot 62 trx, UHB 49), panel di `/stok/outlet` + rekap awal→akhir SO, `/analisis-penjualan/menu-jam` (RPC `analisis_menu_jam`, Marketing tanpa HPP), Catatan Harian tab Tabel Rinci format akunting + Excel sheet Transaksi/Laporan Keuangan (`src/lib/catatan-rinci.ts`), indikator Baru `src/lib/yang-baru.ts`. Baca `docs/so-analisis-menu-catatan-akunting-2026-12-30.md`.

Database pindah ke MariaDB Hostinger 2 Januari 2027: cutover M7 ±3 menit, data identik (157 tabel, 4.765 transaksi Rp211.564.100). RPC baru/ubah ditulis di `src/lib/mysql/rpc/` (+ daftar di `index.ts`), bukan SQL Postgres. File di `~/berkas` (`/api/berkas/*`), tugas terjadwal cron Hostinger `~/tugas.sh`. Rollback = hapus env `MATOER_DB`/`NEXT_PUBLIC_MATOER_DB` + build (data setelah cutover tidak ikut). Baca `docs/migrasi-database-hostinger-2027-01-02.md`.
