-- Daftar Barang sesuai PDF "List Bahan Baku, Dessert, dan Snack Ruma" (22 Des 2026).
-- Nama TIDAK diubah; satuan disamakan dengan PDF; urutan = nomor PDF; tidak ada data/riwayat yang dihapus.

alter table public.bahan add column if not exists kelompok text not null default 'bahan_baku';
alter table public.bahan drop constraint if exists bahan_kelompok_cek;
alter table public.bahan add constraint bahan_kelompok_cek check (kelompok in ('bahan_baku','kemasan_snack','lainnya'));
comment on column public.bahan.kelompok is 'bahan_baku = PDF 1–37, kemasan_snack = kemasan dessert/snack (PDF 38–41), lainnya = di luar daftar PDF';

-- 1) Satuan sesuai PDF. Hanya label kecuali dicatat; angka stok/resep tetap (1 ml dianggap 1 gr).
do $$
declare r record; v jsonb;
begin
  for r in select id, nama, satuan_pakai, satuan_beli from public.bahan
           where deleted_at is null and mode='asli'
             and (satuan_pakai = 'g' or id in ('2660dbd1-a4d1-4cfd-9597-32f041ad1ec5','a2828e66-7823-449a-af62-0328132f668d','d143d5fa-9ddb-416c-afc8-d63f86baf293'))
  loop
    v := jsonb_build_object('satuan_lama', r.satuan_pakai,
      'satuan_baru', case when r.id='d143d5fa-9ddb-416c-afc8-d63f86baf293' then 'pcs' else 'gr' end, 'faktor', 1, 'sumber', 'PDF daftar barang 22 Des');
    update public.bahan set satuan_pakai = v->>'satuan_baru',
      satuan_beli = case when satuan_beli = 'g' then 'gr' else satuan_beli end
    where id = r.id;
    insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
    values (null, 'ubah_satuan_bahan', 'bahan', r.id::text, jsonb_build_object('satuan_pakai', r.satuan_pakai, 'nama', r.nama), v);
  end loop;
end $$;

-- 2) Urutan = nomor PDF 1–37; tiga bahan di luar daftar tetap dipakai resep → kelompok 'lainnya'.
update public.bahan b set urutan = x.no, kelompok = 'bahan_baku'
from (values
 (1,'0b79322c-3e24-4f58-8b2d-3936a2de77bc'),(2,'932a6c21-f499-4bb0-8d84-edd4a32bb066'),(3,'d143d5fa-9ddb-416c-afc8-d63f86baf293'),
 (4,'e9576b07-0195-410f-915a-d39a46b230f5'),(5,'76c8dd54-9a5b-40d6-9771-5cad2e7fc1be'),(6,'ae09c186-91e1-4778-aa8b-9fc91859f11d'),
 (7,'ba43d51e-e5fd-4407-846b-d81cb3784de6'),(8,'de06e2c7-4830-4026-abfa-acc3c51ee0f7'),(9,'1dae8d64-e529-4a46-88a5-ffa7edfa4a43'),
 (10,'54181449-41ec-4927-bce1-08ab20015eb7'),(11,'f6936c8b-109f-4313-9869-3a934bc838e4'),(12,'2660dbd1-a4d1-4cfd-9597-32f041ad1ec5'),
 (13,'9d5db0e1-d460-49a8-9d22-10621267d8ab'),(14,'aa3d1323-b3a6-4a73-8080-1a0f294d2825'),(15,'623ed6bb-2cbd-4573-a4ab-cd63b6dcc02a'),
 (16,'e756d71c-3d7c-4bb7-86b9-84aaaaae99e4'),(17,'1c3f1bbd-c869-47d0-9017-615e91367da8'),(18,'428b3d48-eb6b-4ee8-bf9b-91b26f194f81'),
 (19,'13facb17-a889-458f-843f-fecdf0cb70b5'),(20,'3702ac53-26ed-4274-ab61-75d3d56d3320'),(21,'dbb57e26-7ce9-4c41-8d09-08abd92f6929'),
 (22,'090d156a-d51f-4bf1-bf68-c142e33c240f'),(23,'a2828e66-7823-449a-af62-0328132f668d'),(24,'b0ea28ec-cdcf-43f2-a81c-0a4f04e93208'),
 (25,'c4deeea8-aa2f-4058-9b76-ddd90cd4b417'),(26,'3653cba2-b4e4-498c-a76e-fec3ad123fac'),(27,'dc979eac-a5f5-4c81-8156-fa18498d3901'),
 (28,'1f2311eb-83a5-4fc1-b5ce-e22418ca449c'),(29,'69c8c2ef-177d-472d-a557-b082e6b942fd'),(30,'e850b5a9-7aed-4380-a8ee-e37ad0beabdb'),
 (31,'bb9e25e5-9f41-4c33-8ca7-d2599fb99ce5'),(32,'e59c25c7-c92d-4545-af84-759348df9d37'),(33,'918e84e2-8167-494d-848b-d2df27cfa6bb'),
 (34,'bf01c5be-a665-4f60-b965-2b16038bb310'),(35,'252dcecd-2b48-4a34-86ac-d45e7e0f2e44'),(36,'3fec2b7d-fed4-47ce-8f95-8fd48109430b'),
 (37,'402efdbb-0c8f-4329-8e28-fcc7f6b566a0')) as x(no, id)
where b.id = x.id::uuid;
update public.bahan set kelompok = 'lainnya', urutan = x.no
from (values (91,'ef0d0fe0-f208-4d8e-9f30-1d7467ef23b7'),(92,'10357c02-69be-4317-bc8d-ba2ddfd7bf48'),(93,'d86b58a3-bd8f-45f2-b83e-e386b3d48469')) as x(no,id)
where bahan.id = x.id::uuid;

-- 3) Kemasan dessert & snack PDF 38–41 (baru, stok awal 0).
insert into public.bahan(nama, satuan_beli, satuan_pakai, konversi, kategori, urutan, kelompok, catatan)
select n, 'pcs', 'pcs', 1, 'Kemasan & Cup', no, 'kemasan_snack', 'Ditambahkan dari PDF daftar barang 22 Des 2026'
from (values (38,'Plastik'),(39,'Mika Cheesecake'),(40,'Paper Plate'),(41,'Wooden Spoon')) as x(no, n)
where not exists (select 1 from public.bahan b where lower(b.nama) = lower(x.n) and b.deleted_at is null);

-- 4) Lengkapi baris stok Kominot & UHB untuk semua bahan daftar (stok awal 0, tidak menimpa yang ada).
insert into public.stok(mode, outlet_id, bahan_id, jumlah)
select 'asli', o.id, b.id, 0
from public.bahan b cross join (values ('de5b97c8-31fc-4daf-9478-a19e675503e1'::uuid),('2759bb13-5750-4e50-b7b7-e8d8c5624104'::uuid)) as o(id)
where b.deleted_at is null and b.mode = 'asli'
  and not exists (select 1 from public.stok s where s.outlet_id = o.id and s.bahan_id = b.id and s.mode = 'asli');

-- Urutan titipan = nomor PDF 42–57.
update public.barang_titipan t set urutan = x.no from (values
 (42,'Lumpia Ayam'),(43,'Durian Goreng'),(44,'Cireng'),(45,'Dimsum Goreng'),(46,'French Fries'),(47,'Sosis'),(48,'Nugget'),
 (49,'Croissant'),(50,'Donat Gula Halus'),(51,'Burnt Cheesecake'),(52,'Blueberry Crumble'),(53,'Strawberry Crumble'),
 (54,'Ice Berg Cheesecake'),(55,'New York Cheesecake'),(56,'Matcha Cheesecake'),(57,'Cheesecake Ubi Ungu')) as x(no, n)
where t.nama = x.n;

-- 5) RPC Daftar Barang: tambah / ubah / ubah satuan (dengan konversi) / hapus-atau-arsip / pulihkan / tambah ke outlet.
create or replace function public.daftar_barang_aksi(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  aksi text := p->>'aksi';
  vid uuid := nullif(p->>'id','')::uuid;
  b public.bahan%rowtype;
  f numeric;
  o uuid;
  dipakai boolean;
  baru uuid;
begin
  if auth.uid() is null or not public.punya_peran('{owner,admin_pusat,admin_gudang,finance,hrd}') then
    raise exception 'Tidak berwenang mengubah daftar barang';
  end if;
  if aksi <> 'tambah' then
    select * into b from public.bahan where id = vid and mode = 'asli' for update;
    if not found then raise exception 'Barang tidak ditemukan'; end if;
  end if;

  if aksi = 'tambah' then
    if coalesce(trim(p->>'nama'),'') = '' then raise exception 'Isi nama barang'; end if;
    if coalesce(trim(p->>'satuan'),'') = '' then raise exception 'Isi satuan'; end if;
    if exists (select 1 from public.bahan where lower(nama) = lower(trim(p->>'nama')) and deleted_at is null and mode='asli') then
      raise exception 'Barang dengan nama itu sudah ada';
    end if;
    insert into public.bahan(nama, satuan_beli, satuan_pakai, konversi, kategori, urutan, kelompok, stok_min)
    values (trim(p->>'nama'), trim(p->>'satuan'), trim(p->>'satuan'), 1, coalesce(nullif(p->>'kategori',''),'Lainnya'),
            coalesce((p->>'urutan')::int, 99), coalesce(nullif(p->>'kelompok',''),'bahan_baku'), coalesce((p->>'stok_min')::numeric,0))
    returning id into baru;
    for o in select (jsonb_array_elements_text(coalesce(p->'outlet_ids','[]'::jsonb)))::uuid loop
      if public.boleh_outlet(o) then
        insert into public.stok(mode, outlet_id, bahan_id, jumlah) values ('asli', o, baru, 0);
      end if;
    end loop;
    insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_baru) values (auth.uid(), 'tambah_barang', 'bahan', baru::text, p);
    return jsonb_build_object('ok', 'Barang ditambahkan.', 'id', baru);

  elsif aksi = 'ubah' then
    if coalesce(trim(p->>'nama'),'') = '' then raise exception 'Isi nama barang'; end if;
    update public.bahan set nama = trim(p->>'nama'),
      kategori = coalesce(nullif(p->>'kategori',''), kategori),
      kelompok = coalesce(nullif(p->>'kelompok',''), kelompok),
      urutan = coalesce((p->>'urutan')::int, urutan),
      stok_min = coalesce((p->>'stok_min')::numeric, stok_min)
    where id = vid;
    insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
    values (auth.uid(), 'ubah_barang', 'bahan', vid::text, to_jsonb(b), p);
    return jsonb_build_object('ok', 'Barang diperbarui.');

  elsif aksi = 'ubah_satuan' then
    -- faktor: 1 satuan baru = f satuan lama. Stok, resep, minimum & HPP dikonversi sekali.
    f := (p->>'faktor')::numeric;
    if coalesce(trim(p->>'satuan'),'') = '' then raise exception 'Isi satuan baru'; end if;
    if f is null or f <= 0 then raise exception 'Isi angka konversi lebih dari 0'; end if;
    update public.bahan set satuan_pakai = trim(p->>'satuan'),
      satuan_beli = case when satuan_beli = satuan_pakai then trim(p->>'satuan') else satuan_beli end,
      konversi = case when satuan_beli = satuan_pakai then 1 else round(konversi / f, 3) end,
      stok_min = round(stok_min / f, 3),
      harga_pokok = round(harga_pokok * f, 4)
    where id = vid;
    if f <> 1 then
      update public.stok set jumlah = round(jumlah / f, 3), updated_at = now() where bahan_id = vid;
      update public.resep set takaran = round(takaran / f, 3), satuan_tampil = null where bahan_id = vid and deleted_at is null;
    end if;
    insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
    values (auth.uid(), 'ubah_satuan_bahan', 'bahan', vid::text,
            jsonb_build_object('satuan_pakai', b.satuan_pakai, 'konversi', b.konversi, 'stok_min', b.stok_min, 'harga_pokok', b.harga_pokok),
            jsonb_build_object('satuan_baru', trim(p->>'satuan'), 'faktor', f));
    return jsonb_build_object('ok', 'Satuan diubah.');

  elsif aksi = 'hapus' then
    dipakai := exists (select 1 from public.resep where bahan_id = vid and deleted_at is null)
            or exists (select 1 from public.stok where bahan_id = vid and jumlah <> 0)
            or exists (select 1 from public.mutasi_stok where bahan_id = vid);
    update public.bahan set deleted_at = now() where id = vid;
    if not dipakai then
      delete from public.stok where bahan_id = vid and jumlah = 0;
    end if;
    insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama)
    values (auth.uid(), case when dipakai then 'arsip_barang' else 'hapus_barang' end, 'bahan', vid::text, to_jsonb(b));
    return jsonb_build_object('ok', case when dipakai then 'Barang diarsipkan (riwayat tetap tersimpan).' else 'Barang dihapus.' end);

  elsif aksi = 'pulihkan' then
    update public.bahan set deleted_at = null where id = vid;
    insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id) values (auth.uid(), 'pulihkan_barang', 'bahan', vid::text);
    return jsonb_build_object('ok', 'Barang dipulihkan.');

  elsif aksi = 'tambah_outlet' then
    o := (p->>'outlet_id')::uuid;
    if not public.boleh_outlet(o) then raise exception 'Tidak berwenang untuk outlet ini'; end if;
    insert into public.stok(mode, outlet_id, bahan_id, jumlah)
    select 'asli', o, vid, 0 where not exists (select 1 from public.stok where outlet_id = o and bahan_id = vid and mode='asli');
    return jsonb_build_object('ok', 'Barang ditambahkan ke outlet.');
  end if;
  raise exception 'Aksi tidak dikenal';
end $$;
revoke all on function public.daftar_barang_aksi(jsonb) from public, anon;
grant execute on function public.daftar_barang_aksi(jsonb) to authenticated;
