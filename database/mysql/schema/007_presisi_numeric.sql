-- M6 gladi: numeric tanpa presisi dipetakan ke DECIMAL(38,10). Gladi 1 Jan 2027 membuktikan hanya satu kolom
-- yang di sumber memakai >10 desimal: item_opname.harga_unit (349 baris, nilai hasil bagi HPP/qty, mis.
-- 26.4270613107822410; selisih terbesar bila dipotong 3,8e-11 per unit). Kolom ini dilebarkan agar nilai identik.
ALTER TABLE `item_opname` MODIFY `harga_unit` DECIMAL(38,20) NOT NULL;
