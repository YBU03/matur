# Plan skema inti MySQL — belum DDL siap produksi

Sumber: active-catalog.json (2026-12-02). Setiap kandidat masih perlu validasi nilai, constraint, indeks, kolasi dan izin. Tidak ada tabel bisnis dibuat oleh alat ini.

## Kolom inti

| Sumber | Tipe sumber | Kandidat MySQL | Gate |
|---|---|---|---|
| bni_internal.outlet.kode | text | LONGTEXT | semantic-and-data-validation |
| bni_internal.outlet.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.created_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.biaya_outlet.deleted_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.biaya_outlet.dibuat_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.impor_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.jumlah | bigint | BIGINT | string-transport-validation |
| public.biaya_outlet.kategori_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.keterangan | text | LONGTEXT | semantic-and-data-validation |
| public.biaya_outlet.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.biaya_outlet.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.request_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.sesi_kas_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.biaya_outlet.sumber | text | LONGTEXT | semantic-and-data-validation |
| public.biaya_outlet.tanggal | date | DATE | semantic-and-data-validation |
| public.item_transaksi.catatan | text | LONGTEXT | semantic-and-data-validation |
| public.item_transaksi.harga | bigint | BIGINT | string-transport-validation |
| public.item_transaksi.hpp_teoritis | bigint | BIGINT | string-transport-validation |
| public.item_transaksi.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.item_transaksi.menu_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.item_transaksi.nama | text | LONGTEXT | semantic-and-data-validation |
| public.item_transaksi.qty | integer | INT | semantic-and-data-validation |
| public.item_transaksi.transaksi_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.item_transaksi.varian_ids | ARRAY | BELUM DIPUTUSKAN | manual |
| public.kategori_menu.deleted_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.kategori_menu.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.kategori_menu.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.kategori_menu.nama | text | LONGTEXT | semantic-and-data-validation |
| public.kategori_menu.urutan | integer | INT | semantic-and-data-validation |
| public.laporan_bulanan.bagi_hasil | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_bulanan.beban | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_bulanan.catatan | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.created_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.laporan_bulanan.deleted_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.laporan_bulanan.diskon | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.laporan_bulanan.jabatan_penandatangan | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.karyawan | ARRAY | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.kota_terbit | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.laba_bersih | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.mitra | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.mitra_buka_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.laporan_bulanan.mitra_disetujui | boolean | BOOLEAN | semantic-and-data-validation |
| public.laporan_bulanan.modal_awal | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.nama_outlet | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.laporan_bulanan.pembelian | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.penandatangan | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.pendapatan | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_bulanan.periode | date | DATE | semantic-and-data-validation |
| public.laporan_bulanan.persediaan_akhir | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.persediaan_awal | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.persen_sedekah | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.pj_laporan | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_bulanan.rincian_titipan | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_bulanan.sedekah | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.sumber_excel | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_bulanan.tagihan_titipan | numeric | BELUM DIPUTUSKAN | manual |
| public.laporan_bulanan.tgl_terbit | date | DATE | semantic-and-data-validation |
| public.laporan_bulanan.transfer | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_internal.alasan | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_internal.baseline | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_internal.buka_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.laporan_internal.isian | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_internal.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.laporan_internal.periode | date | DATE | semantic-and-data-validation |
| public.laporan_internal.snapshot | jsonb | JSON | json-numeric-and-query-review |
| public.laporan_internal.sumber | text | LONGTEXT | semantic-and-data-validation |
| public.laporan_internal.updated_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.laporan_internal.updated_by | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.menu.aktif | boolean | BOOLEAN | semantic-and-data-validation |
| public.menu.deleted_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.menu.foto_url | text | LONGTEXT | semantic-and-data-validation |
| public.menu.harga_langsung | bigint | BIGINT | string-transport-validation |
| public.menu.harga_ojol | bigint | BIGINT | string-transport-validation |
| public.menu.harga_titip | bigint | BIGINT | string-transport-validation |
| public.menu.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.menu.induk_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.menu.jenis_kemasan | text | LONGTEXT | semantic-and-data-validation |
| public.menu.kategori_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.menu.kemasan | text | LONGTEXT | semantic-and-data-validation |
| public.menu.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.menu.nama | text | LONGTEXT | semantic-and-data-validation |
| public.menu.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.menu.penyajian | text | LONGTEXT | semantic-and-data-validation |
| public.menu.produsen | text | LONGTEXT | semantic-and-data-validation |
| public.menu.produsen_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.menu.titipan | boolean | BOOLEAN | semantic-and-data-validation |
| public.menu.urutan | integer | INT | semantic-and-data-validation |
| public.outlet.absen_lat | double precision | BELUM DIPUTUSKAN | manual |
| public.outlet.absen_lng | double precision | BELUM DIPUTUSKAN | manual |
| public.outlet.absen_radius_meter | integer | INT | semantic-and-data-validation |
| public.outlet.alamat | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.area_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.outlet.brand_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.outlet.created_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.outlet.deleted_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.outlet.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.outlet.jam_operasional | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.katalog_bersama | boolean | BOOLEAN | semantic-and-data-validation |
| public.outlet.kepemilikan | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.konsep | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.kota | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.outlet.nama | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.pj_laporan_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.outlet.pos_awal_menit | integer | INT | semantic-and-data-validation |
| public.outlet.pos_offline_menit | integer | INT | semantic-and-data-validation |
| public.outlet.profil_versi | integer | INT | semantic-and-data-validation |
| public.outlet.qris_dinamis | boolean | BOOLEAN | semantic-and-data-validation |
| public.outlet.qris_merchant_id | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.qris_mode | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.qris_nama | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.qris_payload | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.qris_penyedia | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.qris_url | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.skema_bagi_hasil_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.outlet.spv_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.outlet.status | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.outlet.tampil_dashboard_pos | boolean | BOOLEAN | semantic-and-data-validation |
| public.outlet.telepon | text | LONGTEXT | semantic-and-data-validation |
| public.outlet.tgl_mulai | date | DATE | semantic-and-data-validation |
| public.outlet.void_wajib_pin | boolean | BOOLEAN | semantic-and-data-validation |
| public.pengguna.aktif | boolean | BOOLEAN | semantic-and-data-validation |
| public.pengguna.akun_tablet | boolean | BOOLEAN | semantic-and-data-validation |
| public.pengguna.created_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.pengguna.email | text | LONGTEXT | semantic-and-data-validation |
| public.pengguna.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.pengguna.jatah_libur | integer | INT | semantic-and-data-validation |
| public.pengguna.nama | text | LONGTEXT | semantic-and-data-validation |
| public.pengguna.no_hp | text | LONGTEXT | semantic-and-data-validation |
| public.pengguna.permintaan | jsonb | JSON | json-numeric-and-query-review |
| public.pengguna.pin_hash | text | LONGTEXT | semantic-and-data-validation |
| public.pengguna.status | text | LONGTEXT | semantic-and-data-validation |
| public.penugasan.area_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.penugasan.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.penugasan.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.penugasan.pengguna_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.penugasan.peran | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.sesi_kas.batas_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.sesi_kas.catatan_tutup | text | LONGTEXT | semantic-and-data-validation |
| public.sesi_kas.dibuka_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.sesi_kas.dibuka_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.dihitung_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.sesi_kas.dihitung_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.ditutup_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.sesi_kas.ditutup_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.fisik_akhir | bigint | BIGINT | string-transport-validation |
| public.sesi_kas.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.kas_harian | boolean | BOOLEAN | semantic-and-data-validation |
| public.sesi_kas.kas_seharusnya | bigint | BIGINT | string-transport-validation |
| public.sesi_kas.kasir_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.modal_laci | bigint | BIGINT | string-transport-validation |
| public.sesi_kas.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.sesi_kas.nama_kasir | text | LONGTEXT | semantic-and-data-validation |
| public.sesi_kas.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.pending_offline | integer | INT | semantic-and-data-validation |
| public.sesi_kas.perangkat_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.pos_tim | boolean | BOOLEAN | semantic-and-data-validation |
| public.sesi_kas.rekap_status | text | LONGTEXT | semantic-and-data-validation |
| public.sesi_kas.seharusnya | bigint | BIGINT | string-transport-validation |
| public.sesi_kas.selisih | bigint | BIGINT | string-transport-validation |
| public.sesi_kas.setoran | bigint | BIGINT | string-transport-validation |
| public.sesi_kas.shift_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.sesi_kas.tanggal_shift | date | DATE | semantic-and-data-validation |
| public.sesi_kas.tutup_otomatis | boolean | BOOLEAN | semantic-and-data-validation |
| public.transaksi.catatan | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.client_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.created_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.transaksi.dibuat_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.dihapus_alasan | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.dihapus_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.transaksi.dihapus_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.diskon | bigint | BIGINT | string-transport-validation |
| public.transaksi.diterima_server_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.transaksi.draft_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.hpp_teoritis | bigint | BIGINT | string-transport-validation |
| public.transaksi.id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.kanal | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.transaksi.koreksi_penjualan | jsonb | JSON | json-numeric-and-query-review |
| public.transaksi.meja | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.mode | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.transaksi.nomor | integer | INT | semantic-and-data-validation |
| public.transaksi.operator_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.operator_nama | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.outlet_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.pelanggan | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.pos_payload_hash | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.promo_snapshot | jsonb | JSON | json-numeric-and-query-review |
| public.transaksi.sesi_kas_id | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |
| public.transaksi.sinkron_offline | boolean | BOOLEAN | semantic-and-data-validation |
| public.transaksi.status | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.status_pesanan | USER-DEFINED | BELUM DIPUTUSKAN | manual |
| public.transaksi.status_sebelum | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.subtotal | bigint | BIGINT | string-transport-validation |
| public.transaksi.sumber_penjualan | jsonb | JSON | json-numeric-and-query-review |
| public.transaksi.tipe | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.total | bigint | BIGINT | string-transport-validation |
| public.transaksi.void_alasan | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.void_at | timestamp with time zone | DATETIME(6) | utc-conversion-and-date-range-review |
| public.transaksi.void_kategori | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.void_nama | text | LONGTEXT | semantic-and-data-validation |
| public.transaksi.void_oleh | uuid | CHAR(36) ASCII COLLATE ascii_bin | stable-id-validation |

## Numerik yang wajib pemeriksaan lanjutan (seluruh schema aplikasi)

- gudang_internal.hpp_kiriman.hpp: numeric (unbounded,unbounded)
- public.absensi.masuk_akurasi: real (24,unbounded)
- public.absensi.masuk_lat: double precision (53,unbounded)
- public.absensi.masuk_lng: double precision (53,unbounded)
- public.absensi.pulang_akurasi: real (24,unbounded)
- public.absensi.pulang_lat: double precision (53,unbounded)
- public.absensi.pulang_lng: double precision (53,unbounded)
- public.hpp_menu.total_hpp: numeric (unbounded,unbounded)
- public.item_kiriman.konversi: numeric (unbounded,unbounded)
- public.item_kiriman.qty: numeric (unbounded,unbounded)
- public.item_kiriman.qty_diterima: numeric (unbounded,unbounded)
- public.item_opname.harga_unit: numeric (unbounded,unbounded)
- public.item_opname.qty_fisik: numeric (unbounded,unbounded)
- public.item_opname.qty_sistem: numeric (unbounded,unbounded)
- public.item_opname_gudang.fisik: numeric (unbounded,unbounded)
- public.item_opname_gudang.hpp: numeric (unbounded,unbounded)
- public.item_opname_gudang.sistem: numeric (unbounded,unbounded)
- public.item_pembelian.konversi: numeric (unbounded,unbounded)
- public.item_pembelian.qty: numeric (unbounded,unbounded)
- public.laporan_bayar.jumlah: numeric (unbounded,unbounded)
- public.laporan_bayar.pembulatan: numeric (unbounded,unbounded)
- public.laporan_bulanan.diskon: numeric (unbounded,unbounded)
- public.laporan_bulanan.laba_bersih: numeric (unbounded,unbounded)
- public.laporan_bulanan.modal_awal: numeric (unbounded,unbounded)
- public.laporan_bulanan.pembelian: numeric (unbounded,unbounded)
- public.laporan_bulanan.persediaan_akhir: numeric (unbounded,unbounded)
- public.laporan_bulanan.persediaan_awal: numeric (unbounded,unbounded)
- public.laporan_bulanan.persen_sedekah: numeric (unbounded,unbounded)
- public.laporan_bulanan.sedekah: numeric (unbounded,unbounded)
- public.laporan_bulanan.tagihan_titipan: numeric (unbounded,unbounded)
- public.mutasi_stok.hpp_gudang: numeric (unbounded,unbounded)
- public.mutasi_stok.jumlah: numeric (unbounded,unbounded)
- public.outlet.absen_lat: double precision (53,unbounded)
- public.outlet.absen_lng: double precision (53,unbounded)
- public.setelan_stok_outlet.minimum: numeric (unbounded,unbounded)
- public.skema_bagi_hasil.persen_sedekah: numeric (unbounded,unbounded)

NUMERIC tanpa precision/scale tidak dipaksa menjadi DECIMAL default. FLOAT/REAL tidak dianggap nominal eksak. Profil nilai aktual dan aturan bisnis harus diputuskan sebelum DDL/import. Enum/array dan tipe khusus tetap manual; default/FK/trigger/RLS/RPC belum dikonversi.
