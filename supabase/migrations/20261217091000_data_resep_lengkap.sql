-- Data resep lengkap 17 Des 2026 (atas "gas" pemilik). Tidak menghapus data: resep lama diarsipkan (deleted_at),
-- stok & mutasi tidak diubah, transaksi lama tidak dihitung ulang. Semua angka bisa diedit lagi di Resep & HPP Menu.
do $$
declare
  beans uuid := '932a6c21-f499-4bb0-8d84-edd4a32bb066'; susu uuid := '1dae8d64-e529-4a46-88a5-ffa7edfa4a43';
  gula uuid := '2660dbd1-a4d1-4cfd-9597-32f041ad1ec5'; cup_hot uuid := 'd86b58a3-bd8f-45f2-b83e-e386b3d48469';
  cup_reg uuid := '10357c02-69be-4317-bc8d-ba2ddfd7bf48'; can uuid := 'e9576b07-0195-410f-915a-d39a46b230f5';
  creamer uuid := 'ba43d51e-e5fd-4407-846b-d81cb3784de6'; caramel uuid := '918e84e2-8167-494d-848b-d2df27cfa6bb';
  coklat uuid := '76c8dd54-9a5b-40d6-9771-5cad2e7fc1be'; skm uuid := 'bb9e25e5-9f41-4c33-8ca7-d2599fb99ce5';
  aren uuid := 'ef0d0fe0-f208-4d8e-9f30-1d7467ef23b7'; matcha uuid := '3702ac53-26ed-4274-ab61-75d3d56d3320';
  syr_coklat uuid := 'ae09c186-91e1-4778-aa8b-9fc91859f11d'; cookies uuid := '428b3d48-eb6b-4ee8-bf9b-91b26f194f81';
  whip uuid := '54181449-41ec-4927-bce1-08ab20015eb7'; teh uuid := '3fec2b7d-fed4-47ce-8f95-8fd48109430b';
  r record; br uuid; lama jsonb;
begin
  -- 1) Sea Salt: HPP per gram salah ketik ×100 (17.020/g). Acuan harga jual gudang 51.060 per pack 300 g = 170,2/g.
  update bahan set harga_pokok = 170.2 where id = '090d156a-d51f-4bf1-bf68-c142e33c240f' and harga_pokok = 17020;

  -- 2) Buah Lychee: stok sudah dihitung per buah oleh barista (SO 39, harga 2.166,67/buah), resep masih 0,05 "kaleng".
  --    Satuan pakai menjadi buah (1 kaleng = 18 buah), HPP 39.000/18; angka stok tidak diubah.
  update bahan set satuan_pakai = 'buah', harga_pokok = round(39000 / 18.0, 4)
   where id = 'd143d5fa-9ddb-416c-afc8-d63f86baf293' and satuan_pakai = 'kaleng';
  update resep set takaran = 1, satuan_tampil = 'buah'
   where bahan_id = 'd143d5fa-9ddb-416c-afc8-d63f86baf293' and deleted_at is null and takaran = 0.05;

  -- 3) Resep menu yang belum ada (dari file HPP RUMA seri Hot; Can = resep Ice + botol Can).
  for r in select * from (values
    ('6ff0f019-2358-402e-ac1a-9dd1699f872c'::uuid, jsonb_build_array(jsonb_build_array(beans, 12.074), jsonb_build_array(cup_hot, 1))),
    ('9e782431-c1b5-4f1b-beef-6150e6ad0375'::uuid, jsonb_build_array(jsonb_build_array(beans, 8.049), jsonb_build_array(susu, 150), jsonb_build_array(gula, 5), jsonb_build_array(cup_hot, 1))),
    ('c573c498-dd81-40ba-b5b8-d0c81d55ed6b'::uuid, jsonb_build_array(jsonb_build_array(beans, 16.049), jsonb_build_array(creamer, 15), jsonb_build_array(susu, 150), jsonb_build_array(caramel, 15), jsonb_build_array(cup_hot, 1))),
    ('c4a86454-c688-463a-9168-296d2d9fd56c'::uuid, jsonb_build_array(jsonb_build_array(coklat, 25), jsonb_build_array(skm, 15), jsonb_build_array(creamer, 10), jsonb_build_array(susu, 100), jsonb_build_array(cup_hot, 1))),
    ('3570a3f6-49fa-4ee9-85d1-4ce1587fa81b'::uuid, jsonb_build_array(jsonb_build_array(beans, 16.049), jsonb_build_array(creamer, 15), jsonb_build_array(aren, 15), jsonb_build_array(susu, 150), jsonb_build_array(cup_hot, 1))),
    ('a172464a-9c95-4a69-b74e-1cd15b2f14fb'::uuid, jsonb_build_array(jsonb_build_array(matcha, 5), jsonb_build_array(susu, 100), jsonb_build_array(skm, 15), jsonb_build_array(gula, 5), jsonb_build_array(creamer, 10), jsonb_build_array(cup_hot, 1))),
    ('10db4558-0dc6-4c12-91ef-6b4d753cf132'::uuid, jsonb_build_array(jsonb_build_array(beans, 8.049), jsonb_build_array(syr_coklat, 15), jsonb_build_array(gula, 5), jsonb_build_array(susu, 150), jsonb_build_array(cup_hot, 1))),
    -- Matcha Cookies (file HPP RUMA): RK Co n Cream Rp1.600 = 20 g Powder Cookies n Cream; Whipping Cream Rp1.000 ≈ 13 ml.
    ('6e85ecd3-a693-4e14-85a5-c2f175c81333'::uuid, jsonb_build_array(jsonb_build_array(matcha, 5), jsonb_build_array(cookies, 20), jsonb_build_array(susu, 100), jsonb_build_array(skm, 20), jsonb_build_array(gula, 10), jsonb_build_array(whip, 13), jsonb_build_array(creamer, 10), jsonb_build_array(cup_reg, 1))),
    -- Teh Java: pola Jasmine Tea (biang teh 50 ml = 2,5 g teh, gula cair 30) + cup reg.
    ('21f0cb11-5a1c-4103-931c-62e522aae9a3'::uuid, jsonb_build_array(jsonb_build_array(teh, 2.5), jsonb_build_array(gula, 30), jsonb_build_array(cup_reg, 1))),
    -- Cup (tambahan cup dijual Rp2.000) = 1 set cup reg.
    ('39d192bc-b26f-4054-83d3-ec64d8229164'::uuid, jsonb_build_array(jsonb_build_array(cup_reg, 1))),
    -- Can Series = resep Ice menu asal, cup diganti botol Can.
    ('b8fc26d8-06e9-4d4b-bf29-f4f695fb6429'::uuid, jsonb_build_array(jsonb_build_array(beans, 8.049), jsonb_build_array(susu, 100), jsonb_build_array(gula, 15), jsonb_build_array(can, 1))),
    ('9675b468-b14d-44a1-a809-0b8a651094ee'::uuid, jsonb_build_array(jsonb_build_array(beans, 16.049), jsonb_build_array(creamer, 20), jsonb_build_array(susu, 100), jsonb_build_array(caramel, 20), jsonb_build_array(can, 1))),
    ('3b3ca013-39f0-44ae-8f58-3cf1add13cb2'::uuid, jsonb_build_array(jsonb_build_array(beans, 16.049), jsonb_build_array(aren, 20), jsonb_build_array(creamer, 20), jsonb_build_array(susu, 100), jsonb_build_array(can, 1)))
  ) v(menu_id, isi) loop
    -- hanya isi menu yang aktif, bukan titipan, dan resepnya masih kosong (KSK Can: hanya bila resepnya masih botol saja)
    if not exists (select 1 from menu where id = r.menu_id and deleted_at is null and not titipan) then continue; end if;
    if r.menu_id = '3b3ca013-39f0-44ae-8f58-3cf1add13cb2' then
      if (select count(*) from resep where menu_id = r.menu_id and deleted_at is null and varian_id is null) <> 1 then continue; end if;
    elsif exists (select 1 from resep where menu_id = r.menu_id and deleted_at is null and varian_id is null) then continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('bahan_id', bahan_id, 'takaran', takaran)), '[]') into lama from resep where menu_id = r.menu_id and deleted_at is null and varian_id is null;
    update resep set deleted_at = now() where menu_id = r.menu_id and deleted_at is null and varian_id is null;
    insert into resep(mode, menu_id, varian_id, bahan_id, takaran)
    select 'asli', r.menu_id, null, (x->>0)::uuid, (x->>1)::numeric from jsonb_array_elements(r.isi) x;
    insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
    values (null, 'resep_menu', 'menu', r.menu_id::text, lama, r.isi);
  end loop;

  -- 4) Donat Gula Halus, Croissant, Tumbler 650ml menjadi produk titipan (tanpa resep). Harga produsen belum diketahui → 0,
  --    ditandai di Pemeriksaan resep "Titipan tanpa harga produsen" untuk diisi lewat Edit HPP / Titipan Produk.
  for r in select * from (values
    ('ac679307-6250-480a-915d-60a31c8cfa42'::uuid, 'dessert', 'pcs'),
    ('13a75cde-cbde-4fe1-bc27-493d2418b05e'::uuid, 'dessert', 'pcs'),
    ('f4e4ce55-63a5-4f2f-aaaa-7452187cb828'::uuid, 'lain', 'pcs')
  ) v(menu_id, kelompok, satuan) loop
    if not exists (select 1 from menu where id = r.menu_id and deleted_at is null and not titipan) then continue; end if;
    select id into br from barang_titipan where lower(nama) = lower((select nama from menu where id = r.menu_id));
    if br is null then
      insert into barang_titipan(nama, kelompok, satuan, harga, aktif)
      select nama, r.kelompok, r.satuan, 0, true from menu where id = r.menu_id returning id into br;
    end if;
    update resep set deleted_at = now() where menu_id = r.menu_id and deleted_at is null;
    update menu set titipan = true where id = r.menu_id;
    insert into isi_titipan(menu_id, barang_id, qty) values (r.menu_id, br, 1) on conflict do nothing;
    perform matur_internal.sinkron_harga_titip(r.menu_id);
    insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
    values (null, 'jadikan_titipan', 'menu', r.menu_id::text, null, jsonb_build_object('barang_id', br, 'harga', 0));
  end loop;
end $$;
