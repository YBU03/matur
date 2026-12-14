# Inventaris sumber migrasi MySQL

Dihasilkan ulang: node scripts/migration/inventory.mjs

Static candidate inventory; historical SQL, not current live catalog. Comments and removed objects may appear. from() also includes bucket names; dynamic/wrapped calls need manual review.

- runtimeSourceFiles: 635
- migrationFiles: 207
- literalRpcNames: 189
- fromNames: 85
- historicalTableNames: 154
- historicalFunctionNames: 512
- dynamicRpcCandidates: 8

## Kandidat RPC paling banyak dirujuk

| Nama | Referensi |
|---|---:|
| ringkasan_penjualan | 5 |
| atur_pin | 3 |
| staf_jadwal | 3 |
| atur_password | 2 |
| atur_qris_integrasi | 2 |
| buat_pengguna | 2 |
| buka_sesi_kas | 2 |
| daftar_promo | 2 |
| draft_pos_tim | 2 |
| hapus_pengguna | 2 |
| hubungkan_akun_karyawan | 2 |
| jadwal_mitra_mingguan | 2 |
| karyawan_outlet_saya | 2 |
| kas_tertinggal | 2 |
| laporan_alur_shift_pos | 2 |
| laporan_stok_outlet | 2 |
| otorisasi_pin_pos | 2 |
| pengaturan_retensi_foto | 2 |
| profil_kurang | 2 |
| rekap_harian | 2 |
| riwayat_kas_otomatis | 2 |
| sidik_dashboard | 2 |
| simpan_laporan_internal | 2 |
| absen_karyawan | 1 |
| ajukan_izin | 1 |

Detail lokasi ada di source-inventory.json. Nama tidak menunjukkan berat query atau prioritas bisnis. Auth/RLS/storage/realtime dan SQL dinamis wajib ditinjau manual sebelum konversi.
