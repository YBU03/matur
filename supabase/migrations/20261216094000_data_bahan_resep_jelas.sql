-- Data (16 Des 2026, disetujui pemilik "kerjakan semuanya"): hanya TAMBAHAN & perbaikan resep yang tidak butuh takaran SOP.
-- Tidak menghapus data: resep lama ditandai deleted_at (riwayat tetap), transaksi lama tidak dihitung ulang.
do $$
declare v_air uuid; v_menu_air uuid := '6d6866cd-f71f-4cd7-bd1d-601c4206da0c'; v_ksk uuid := '3b3ca013-39f0-44ae-8f58-3cf1add13cb2';
  v_can uuid := 'e9576b07-0195-410f-915a-d39a46b230f5'; v_lem_baru uuid := '13facb17-a889-458f-843f-fecdf0cb70b5';
  v_resep_lem uuid := '6a9fdf39-faf2-4e01-8c83-762eb6b4a23e'; v_menu_lem uuid;
begin
  -- 1) Bahan baru Air Mineral (botol) sesuai daftar PDF; harga pokok diisi Gudang kemudian.
  select id into v_air from bahan where mode = 'asli' and deleted_at is null and lower(nama) = 'air mineral';
  if v_air is null then
    insert into bahan (mode, nama, satuan_beli, satuan_pakai, konversi, kategori, urutan, catatan)
    values ('asli', 'Air Mineral', 'botol', 'botol', 1, 'Lainnya', 40, 'Ditambahkan 16 Des 2026 dari daftar bahan baku PDF; resep Mineral Water = 1 botol')
    returning id into v_air;
  end if;
  -- 2) Mineral Water = 1 botol Air Mineral
  if not exists (select 1 from resep where menu_id = v_menu_air and deleted_at is null) then
    insert into resep (mode, menu_id, bahan_id, takaran) values ('asli', v_menu_air, v_air, 1);
  end if;
  -- 3) KSK Can Series = 1 Set Can Bottle (bahan lain menyusul sesuai SOP)
  if not exists (select 1 from resep where menu_id = v_ksk and bahan_id = v_can and deleted_at is null) then
    insert into resep (mode, menu_id, bahan_id, takaran) values ('asli', v_ksk, v_can, 1);
  end if;
  -- 4) Lemonade: resep menunjuk Powder Lemonade LAMA yang sudah dihapus (takaran 0,007 dalam satuan pack).
  --    Pindah ke Powder Lemonade aktif dengan jumlah fisik sama: 0,007 pack × 640 gr = 4,48 gr.
  select menu_id into v_menu_lem from resep where id = v_resep_lem and deleted_at is null
     and bahan_id in (select id from bahan where deleted_at is not null);
  if v_menu_lem is not null then
    update resep set deleted_at = now() where id = v_resep_lem;
    insert into resep (mode, menu_id, bahan_id, takaran) values ('asli', v_menu_lem, v_lem_baru, 4.48);
  end if;
end $$;
