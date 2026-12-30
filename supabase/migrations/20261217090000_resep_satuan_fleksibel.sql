-- Resep dengan satuan takaran fleksibel + "Jadikan titipan" + pemeriksaan resep lebih lengkap (17 Des 2026).
-- Takaran tetap DISIMPAN dalam satuan pakai bahan (dipakai POS untuk potong stok & HPP — mesin transaksi tidak berubah).
-- Kolom satuan_tampil hanya mengingat satuan yang dipilih pengguna saat mengetik (mis. kg, liter, pack, sdm) untuk tampilan.

alter table public.resep add column if not exists satuan_tampil text;
alter table public.resep drop constraint if exists resep_satuan_tampil_cek;
alter table public.resep add constraint resep_satuan_tampil_cek check (satuan_tampil is null or length(trim(satuan_tampil)) between 1 and 20);

create or replace function menu_internal.atur_resep(p jsonb)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare m menu; x jsonb; n integer:=0; lama jsonb;
begin
 if auth.uid() is null or not punya_peran('{owner,admin_pusat,admin_gudang,hrd,finance}') then raise exception 'Hanya Owner/Admin Pusat/Admin Gudang/HRD/Finance yang dapat mengatur resep';end if;
 if octet_length(p::text)>100000 then raise exception 'Data terlalu besar';end if;
 select * into m from menu where id=(p->>'menu_id')::uuid and mode='asli' and deleted_at is null for update;
 if m.id is null then raise exception 'Menu tidak ditemukan';end if;
 if coalesce(m.titipan,false) then raise exception 'Produk titipan memakai harga titip, bukan resep';end if;
 if jsonb_typeof(p->'bahan') is distinct from 'array' or jsonb_array_length(p->'bahan')>100 then raise exception 'Isi 0-100 bahan';end if;
 if exists(select 1 from jsonb_array_elements(p->'bahan') z where jsonb_typeof(z)<>'object'
   or coalesce(z->>'bahan_id','') !~ '^[0-9a-f-]{36}$'
   or coalesce(z->>'takaran','') !~ '^[0-9]{1,7}(\.[0-9]{1,3})?$' or (z->>'takaran')::numeric<=0 or (z->>'takaran')::numeric>1000000) then
  raise exception 'Takaran wajib angka lebih dari 0 (maks. 3 desimal dalam satuan pakai)';end if;
 if exists(select 1 from jsonb_array_elements(p->'bahan') z where z ? 'satuan' and jsonb_typeof(z->'satuan')<>'null'
   and (jsonb_typeof(z->'satuan')<>'string' or length(trim(z->>'satuan')) not between 1 and 20)) then raise exception 'Satuan tampilan maksimal 20 huruf';end if;
 if exists(select 1 from jsonb_array_elements(p->'bahan') z group by z->>'bahan_id' having count(*)>1) then raise exception 'Bahan tidak boleh berulang';end if;
 if exists(select 1 from jsonb_array_elements(p->'bahan') z where not exists(select 1 from bahan b where b.id=(z->>'bahan_id')::uuid and b.mode='asli' and b.deleted_at is null)) then raise exception 'Bahan tidak ditemukan';end if;
 select coalesce(jsonb_agg(jsonb_build_object('bahan_id',bahan_id,'takaran',takaran,'satuan',satuan_tampil)),'[]') into lama from resep where menu_id=m.id and varian_id is null and mode='asli' and deleted_at is null;
 update resep set deleted_at=now() where menu_id=m.id and varian_id is null and mode='asli' and deleted_at is null;
 for x in select * from jsonb_array_elements(p->'bahan') loop
  insert into resep(mode,menu_id,varian_id,bahan_id,takaran,satuan_tampil)
  values('asli',m.id,null,(x->>'bahan_id')::uuid,(x->>'takaran')::numeric,nullif(trim(coalesce(x->>'satuan','')),''));
  n:=n+1;
 end loop;
 insert into log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_lama,nilai_baru) values(auth.uid(),'resep_menu','menu',m.id::text,lama,p->'bahan');
 return n;
end $function$;

-- Ubah menu tanpa bahan (donat, croissant, merchandise) menjadi produk titipan dengan satu barang titipan.
-- Resep lama (jika ada) diarsipkan (deleted_at), tidak dihapus; transaksi lama tidak berubah.
create or replace function menu_internal.jadikan_titipan(p_menu uuid, p_harga numeric, p_produsen uuid, p_kelompok text, p_satuan text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare m menu; br uuid; nm_prod text; lama jsonb;
begin
 if auth.uid() is null or not matur_internal.boleh_atur_titipan() then raise exception 'Hanya Owner/Admin Pusat/Finance/HRD/Admin Gudang'; end if;
 if p_harga is null or p_harga < 0 or p_harga > 100000000 then raise exception 'Harga produsen 0 s.d. 100 juta'; end if;
 if coalesce(p_kelompok,'') not in ('dessert','snack','lain') then raise exception 'Kelompok harus dessert/snack/lain'; end if;
 if length(trim(coalesce(p_satuan,''))) not between 1 and 20 then raise exception 'Satuan 1-20 huruf'; end if;
 select * into m from menu where id = p_menu and mode = 'asli' and deleted_at is null for update;
 if m.id is null then raise exception 'Menu tidak ditemukan'; end if;
 if m.titipan then raise exception 'Menu sudah titipan'; end if;
 if exists (select 1 from menu k where k.induk_id = m.id and k.deleted_at is null) then raise exception 'Menu berkemasan tidak bisa dijadikan titipan'; end if;
 if p_produsen is not null then
   select nama into nm_prod from produsen_titipan where id = p_produsen and deleted_at is null;
   if nm_prod is null then raise exception 'Produsen tidak ditemukan'; end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('bahan_id',bahan_id,'takaran',takaran)),'[]') into lama from resep where menu_id=m.id and mode='asli' and deleted_at is null;
 update resep set deleted_at = now() where menu_id = m.id and mode = 'asli' and deleted_at is null;
 select id into br from barang_titipan where lower(nama) = lower(m.nama);
 if br is null then
   insert into barang_titipan(nama, kelompok, satuan, harga, produsen_id, produsen, aktif)
   values (m.nama, p_kelompok, trim(p_satuan), p_harga, p_produsen, nm_prod, true) returning id into br;
 else
   update barang_titipan set harga = p_harga, aktif = true, produsen_id = coalesce(p_produsen, produsen_id), produsen = coalesce(nm_prod, produsen), updated_at = now() where id = br;
 end if;
 update menu set titipan = true, produsen_id = coalesce(p_produsen, produsen_id), produsen = coalesce(nm_prod, produsen) where id = m.id;
 insert into isi_titipan(menu_id, barang_id, qty) values (m.id, br, 1) on conflict (menu_id, barang_id) do nothing;
 perform matur_internal.sinkron_harga_titip(m.id);
 insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
 values (auth.uid(), 'jadikan_titipan', 'menu', m.id::text, jsonb_build_object('resep', lama, 'harga_titip', m.harga_titip),
         jsonb_build_object('barang_id', br, 'harga', p_harga, 'produsen_id', p_produsen));
 return jsonb_build_object('ok', m.nama || ' sekarang produk titipan', 'barang_id', br);
end $function$;
revoke all on function menu_internal.jadikan_titipan(uuid, numeric, uuid, text, text) from public, anon;

create or replace function public.jadikan_titipan(p_menu uuid, p_harga numeric, p_produsen uuid default null, p_kelompok text default 'snack', p_satuan text default 'pcs')
returns jsonb language sql set search_path to '' as $$ select menu_internal.jadikan_titipan(p_menu, p_harga, p_produsen, p_kelompok, p_satuan) $$;
revoke all on function public.jadikan_titipan(uuid, numeric, uuid, text, text) from public, anon;
grant execute on function public.jadikan_titipan(uuid, numeric, uuid, text, text) to authenticated;
grant usage on schema menu_internal to authenticated;
grant execute on function menu_internal.jadikan_titipan(uuid, numeric, uuid, text, text) to authenticated;

-- Pemeriksaan resep: takaran janggal kini = kemungkinan salah ketik (< 0,05 g/ml, atau pecahan < 0,1 untuk satuan hitung),
-- ditambah harga bahan yang tidak masuk akal (HPP per satuan pakai jauh dari harga kemasan ÷ isi) dan titipan tanpa harga produsen.
create or replace function public.cek_resep_menu(p_outlet uuid default null, p_hari int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare mulai timestamptz; hasil jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.pengguna where id = auth.uid() and status = 'aktif') then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is not null and not stok_outlet_internal.lihat(p_outlet) then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is null and not (stok_outlet_internal.pusat() or public.punya_peran('{finance,hrd,manajer_area}')) then raise exception 'Pilih outlet yang diizinkan'; end if;
  mulai := now() - make_interval(days => least(greatest(coalesce(p_hari, 30), 1), 366));
  with lokasi as (
    select id from public.outlet where mode = 'asli' and deleted_at is null and (p_outlet is null or id = p_outlet) and stok_outlet_internal.lihat(id)
  ),
  jual as (
    select i.menu_id, sum(i.qty) qty, max(t.created_at) terakhir
      from public.item_transaksi i join public.transaksi t on t.id = i.transaksi_id
     where t.mode = 'asli' and t.status = 'lunas' and t.created_at >= mulai
       and t.outlet_id in (select id from lokasi)
     group by 1
  ),
  m as (
    select j.menu_id, j.qty, j.terakhir, mn.nama, mn.titipan, ind.nama induk,
           exists (select 1 from public.resep r where r.menu_id = j.menu_id and r.deleted_at is null) ada_resep,
           exists (select 1 from public.isi_titipan it where it.menu_id = j.menu_id) ada_isi
      from jual j join public.menu mn on mn.id = j.menu_id left join public.menu ind on ind.id = mn.induk_id
  ),
  bh as (
    select b.*, coalesce(nullif(b.harga_jual_gudang, 0), nullif(b.harga_beli, 0))::numeric / nullif(b.konversi, 0) acuan
      from public.bahan b where b.mode = 'asli' and b.deleted_at is null
  )
  select jsonb_build_object(
    'tanpa_resep', coalesce((select jsonb_agg(jsonb_build_object('menu_id', menu_id, 'nama', nama, 'induk', induk, 'terjual', qty, 'terakhir', terakhir) order by qty desc)
                     from m where not titipan and not ada_resep and not ada_isi), '[]'::jsonb),
    'titipan_tanpa_barang', coalesce((select jsonb_agg(jsonb_build_object('menu_id', menu_id, 'nama', nama, 'induk', induk, 'terjual', qty, 'terakhir', terakhir) order by qty desc)
                     from m where titipan and not ada_isi), '[]'::jsonb),
    'titipan_tanpa_harga', coalesce((select jsonb_agg(jsonb_build_object('menu_id', mn.id, 'nama', mn.nama, 'harga_jual', mn.harga_langsung) order by mn.nama)
                     from public.menu mn where mn.mode = 'asli' and mn.deleted_at is null and mn.aktif and mn.titipan and coalesce(mn.harga_titip, 0) <= 0), '[]'::jsonb),
    'bahan_tak_terpakai', coalesce((select jsonb_agg(jsonb_build_object('bahan_id', b.id, 'nama', b.nama, 'satuan', b.satuan_pakai, 'kategori', b.kategori) order by b.kategori, b.nama)
                     from bh b where not exists (select 1 from public.resep r join public.menu mn on mn.id = r.menu_id and mn.deleted_at is null where r.bahan_id = b.id and r.deleted_at is null)), '[]'::jsonb),
    'takaran_janggal', coalesce((select jsonb_agg(jsonb_build_object('menu_id', mn.id, 'menu', mn.nama, 'bahan', b.nama, 'takaran', r.takaran, 'satuan', b.satuan_pakai) order by mn.nama)
                     from public.resep r join public.bahan b on b.id = r.bahan_id join public.menu mn on mn.id = r.menu_id
                    where r.deleted_at is null and mn.deleted_at is null and mn.mode = 'asli' and r.takaran > 0
                      and ((lower(b.satuan_pakai) in ('g', 'gr', 'gram', 'ml') and r.takaran < 0.05)
                        or (lower(b.satuan_pakai) not in ('g', 'gr', 'gram', 'ml', 'kg', 'l', 'liter') and r.takaran < 0.1))), '[]'::jsonb),
    'harga_janggal', coalesce((select jsonb_agg(jsonb_build_object('bahan_id', b.id, 'nama', b.nama, 'satuan', b.satuan_pakai, 'harga_pokok', b.harga_pokok,
                       'acuan', round(b.acuan, 4), 'satuan_beli', b.satuan_beli, 'konversi', b.konversi) order by b.nama)
                     from bh b where b.harga_pokok > 0 and b.acuan > 0 and (b.harga_pokok > b.acuan * 3 or b.harga_pokok < b.acuan / 3)), '[]'::jsonb),
    'bahan_terhapus', coalesce((select jsonb_agg(jsonb_build_object('menu_id', mn.id, 'menu', mn.nama, 'bahan', b.nama, 'takaran', r.takaran, 'satuan', b.satuan_pakai,
                       'pengganti', (select b2.nama from public.bahan b2 where b2.mode = 'asli' and b2.deleted_at is null and lower(b2.nama) = lower(b.nama) limit 1)) order by mn.nama)
                     from public.resep r join public.bahan b on b.id = r.bahan_id join public.menu mn on mn.id = r.menu_id
                    where r.deleted_at is null and mn.deleted_at is null and mn.mode = 'asli' and b.deleted_at is not null), '[]'::jsonb),
    'hari', least(greatest(coalesce(p_hari, 30), 1), 366)
  ) into hasil;
  return hasil;
end $$;

revoke all on function public.cek_resep_menu(uuid, int) from public, anon;
grant execute on function public.cek_resep_menu(uuid, int) to authenticated;
