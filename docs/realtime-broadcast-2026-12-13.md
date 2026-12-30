# Realtime Broadcast pengganti postgres_changes (13 Des 2026)

## Alasan
`pg_stat_statements` sejak 1 Des: polling WAL layanan Realtime (`realtime.list_changes`, 1,25 juta panggilan)
memakan ±55% waktu CPU database. Penyebabnya langganan `postgres_changes` di browser.

## Cara kerja sekarang
- Trigger per **pernyataan** `public.siar_perubahan()` (`siar_tambah`/`siar_ubah`/`siar_hapus`) di 10 tabel yang
  dulu ada di publikasi: pengguna, penugasan, stok, absensi, pengajuan_izin, tukar_shift, titipan_masuk, notifikasi,
  sinyal_antrean_pos, sinyal_dashboard.
- Mengirim `realtime.send('{}', 'ubah', topik, private=true)`; payload kosong, hanya pemicu muat ulang.
  Satu pesan per topik per transaksi (GUC lokal `matoer.siar_terkirim`). Error siaran ditelan: penulisan data tidak pernah gagal.
- Topik: `t:<tabel>`, `t:<tabel>:outlet:<outlet_id>`, `t:<tabel>:pengguna:<pengguna_id>`, `t:pengguna:id:<id>`.
- RLS `realtime.messages`: kebijakan "dengar siaran matoer" — authenticated boleh mendengar `t:%`;
  `t:notifikasi…` hanya `t:notifikasi:pengguna:<uid sendiri>`. Tidak ada kebijakan INSERT (klien tidak bisa menyiarkan).
- Klien: `src/lib/siaran.ts` (`topikSiaran`, `dengarSiaran` — satu kanal per topik dipakai bersama, tutup tertunda 10 dtk).
  `LiveRefresh` tetap menerima `{table, filter}` lama dan memetakannya ke topik; `DashboardLive` → `t:sinyal_dashboard`;
  antrean barista → `t:sinyal_antrean_pos:outlet:<id>`. Cadangan polling/visibilitas tidak berubah.
- Publikasi `supabase_realtime` dikosongkan (`20261213061000_kosongkan_publikasi_realtime.sql`) setelah klien baru terpasang.

## Aturan
- Halaman baru yang butuh realtime: pakai `LiveRefresh`/`dengarSiaran`, jangan `postgres_changes`.
- Tabel baru yang perlu dipantau: tambahkan trigger `siar_*` (lihat migrasi), jangan tambahkan ke publikasi.
- Tabel jadwal_shift, shift_outlet, sesi_kas, transaksi, profil_karyawan memang tidak pernah dipublikasi;
  halaman-halaman itu tetap memakai polling cadangan seperti sebelumnya.

## Rollback
Kembalikan tabel ke publikasi (`alter publication supabase_realtime add table …`) dan revert commit klien.
Trigger siaran boleh tetap ada (tidak mengganggu).
