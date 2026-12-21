# Stok Masuk–Keluar, Titipan, Menu per Outlet, Mode Hemat, Versi Baru (21 Des 2026)

## A. Banner "Versi baru" & error Server Action
- Penyebab error Marketing di `/analisis-penjualan`: halaman terbuka sejak sebelum deploy → ID Server Action lama ("was not found on the server").
- `next.config.ts` menanam `NEXT_PUBLIC_VERSI` saat build; `/api/versi` mengembalikannya (di luar middleware).
- `src/components/versi-baru.tsx` (root layout): cek hanya saat fokus/tab terlihat/ketuk, maks. 1×/5 menit (tanpa polling). Respons ber-header `x-nextjs-action-not-found` → pesan merah "muat ulang". Di halaman kasir/POS tombol meminta konfirmasi.
- `src/lib/pesan-galat.ts` mengubah galat teknis menjadi pesan ramah.
- Opsional (pemilik, hPanel → Node.js env): `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` tetap agar ID action stabil antar build. Belum diisi.

## B. Stok Masuk–Keluar & SO — `/stok-masuk-keluar`
- Owner, Admin Pusat, Admin Gudang, Finance, HRD. Lokasi Gudang hanya Owner/Admin Pusat/Admin Gudang/Finance.
- Kolom: awal, masuk, terjual (pakai−kembali), waste, keluar lain (marketing/lain), SO/koreksi, akhir, nilai. Klik baris → rincian harian. Data dari RPC baca `kartu_stok_harian` / `pergerakan_stok_gudang` (≤93 hari), helper `src/lib/stok-masuk-keluar.ts`.
- Tab Stock Opname memakai mesin SO outlet yang sudah ada (`simpan_opname_terukur`, review selisih) — benar-benar mengoreksi stok. Gudang → `/gudang/opname` (HRD tidak punya akses gudang; tidak diubah).
- Koreksi/waste per baris hanya Owner/Admin Pusat/Admin Gudang (`kelola_stok_outlet`, idempoten, wajib alasan). Finance/HRD mengoreksi lewat SO.
- Ekspor Excel & PDF.

## C. Titipan
- RPC `keluarkan_titipan(menu, arsip_menu)`: hapus isi titipan, barang yatim dihapus bila belum ada riwayat masuk (selain itu dinonaktifkan), resep lama dipulihkan, log audit. Peran: `boleh_atur_titipan` (owner/admin_pusat/finance/hrd/admin_gudang).
- Tumbler dikeluarkan dari titipan & menunya diarsipkan (0 penjualan, 0 riwayat masuk).
- Tombol "+ Jadikan menu titipan", "🗑 Keluarkan dari titipan", "✏️ Edit", "🗑 Hapus", "↩ Aktifkan lagi".

## E. Menu per outlet (centang)
- Kolom `menu.outlet_ids uuid[]` (null = semua outlet). Satu menu, bukan salinan per outlet. Kemasan ikut induk (trigger).
- `katalog_pos` & `usaha_internal.menu_boleh` (guard checkout) memeriksa `outlet_ids`. Katalog semua outlet identik sebelum/sesudah migrasi.
- Master Menu: fieldset "Tersedia di outlet" saat tambah & ubah; kolom lokasi; Resep & HPP Menu memfilter sesuai. Menu khusus lama (Kominot/UHB) tetap; salinan yang mungkin dibuat #141 tidak dihapus.

## D. Mode Hemat
- `src/lib/mode-hemat.ts` + `src/components/mode-hemat.tsx` (root layout). Tidur setelah N menit tidak disentuh (default 10), 1 menit saat jam tenang (default 02–06 WIB); tab tersembunyi juga dianggap tidur. Ketuk → bangun & segarkan sekali.
- Saat tidur: DashboardLive, LiveRefresh, omzet kasir, verifikasi POS, rekonsiliasi antrean (bila realtime terhubung), detak perangkat POS, panel perangkat berhenti. Antrean transaksi offline tetap dikirim; siaran pesanan online & push tetap tersambung; tidak logout.
- Tidak tidur saat keranjang POS berisi (`tandaiSibuk`).
- Setelan: `perusahaan.mode_hemat` (jsonb), RPC `setelan_mode_hemat` (baca) / `atur_mode_hemat` (Owner/Admin Pusat, log). UI di `/pengaturan/pos`. Klien membaca `/api/mode-hemat` sekali per tab (cache 30 menit).
