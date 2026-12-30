-- Perbaikan default clock_timestamp() (sudah terkandung di 001 hasil generator baru); hanya untuk basis data yang dibuat dari 001 versi lama. Idempoten.
ALTER TABLE `matur_internal__pos_testing` MODIFY `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `pos_kas_internal__pin_percobaan` MODIFY `sejak` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `pos_kas_internal__riwayat_lanjut` MODIFY `diizinkan_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `pos_kas_internal__shift_baru` MODIFY `mulai_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `belanja_proyek` MODIFY `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `draft_opname_outlet` MODIFY `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `opname_gudang` MODIFY `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
ALTER TABLE `support_outlet` MODIFY `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
