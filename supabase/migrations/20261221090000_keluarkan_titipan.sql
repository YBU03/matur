-- Keluarkan menu dari titipan (kebalikan jadikan_titipan). Tidak menghapus riwayat:
-- isi lama dicatat di log_aktivitas, resep yang diarsipkan saat dijadikan titipan dipulihkan bila belum ada resep aktif,
-- barang titipan yang tidak dipakai menu lain dihapus bila belum punya riwayat setoran, atau dinonaktifkan bila sudah.
create or replace function menu_internal.keluarkan_titipan(p_menu uuid, p_arsip_menu boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare m menu; isi_lama jsonb; br uuid; pulih int := 0; hapus int := 0; nonaktif int := 0; terakhir timestamptz;
begin
 if auth.uid() is null or not matur_internal.boleh_atur_titipan() then raise exception 'Hanya Owner/Admin Pusat/Finance/HRD/Admin Gudang'; end if;
 select * into m from menu where id = p_menu and mode = 'asli' and deleted_at is null for update;
 if m.id is null then raise exception 'Menu tidak ditemukan'; end if;
 if not m.titipan then raise exception 'Menu ini bukan titipan'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('barang_id', barang_id, 'qty', qty)), '[]') into isi_lama from isi_titipan where menu_id = m.id;
 for br in select barang_id from isi_titipan where menu_id = m.id loop
   delete from isi_titipan where menu_id = m.id and barang_id = br;
   if not exists (select 1 from isi_titipan where barang_id = br) then
     if exists (select 1 from titipan_masuk where barang_id = br) then
       update barang_titipan set aktif = false, updated_at = now() where id = br and aktif; nonaktif := nonaktif + 1;
     else
       insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama)
       select auth.uid(), 'hapus_barang_titipan', 'barang_titipan', b.id::text, to_jsonb(b) from barang_titipan b where b.id = br;
       delete from barang_titipan where id = br; hapus := hapus + 1;
     end if;
   end if;
 end loop;
 if not exists (select 1 from resep where menu_id = m.id and mode = 'asli' and deleted_at is null) then
   select max(deleted_at) into terakhir from resep where menu_id = m.id and mode = 'asli' and deleted_at is not null;
   if terakhir is not null then
     update resep set deleted_at = null where menu_id = m.id and mode = 'asli' and deleted_at = terakhir;
     get diagnostics pulih = row_count;
   end if;
 end if;
 update menu set titipan = false, aktif = case when p_arsip_menu then false else aktif end where id = m.id;
 insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
 values (auth.uid(), 'keluarkan_titipan', 'menu', m.id::text,
         jsonb_build_object('isi', isi_lama, 'harga_titip', m.harga_titip, 'aktif', m.aktif),
         jsonb_build_object('resep_dipulihkan', pulih, 'barang_dihapus', hapus, 'barang_dinonaktifkan', nonaktif, 'menu_diarsipkan', p_arsip_menu));
 return jsonb_build_object('ok', m.nama || ' dikeluarkan dari titipan'
   || case when p_arsip_menu then ' dan disembunyikan dari POS' else '' end
   || case when pulih > 0 then ' · resep lama dipulihkan' else ' · isi resepnya di Resep & HPP Menu' end,
   'resep_dipulihkan', pulih);
end $function$;
revoke all on function menu_internal.keluarkan_titipan(uuid, boolean) from public, anon;
grant execute on function menu_internal.keluarkan_titipan(uuid, boolean) to authenticated;

create or replace function public.keluarkan_titipan(p_menu uuid, p_arsip_menu boolean default false)
returns jsonb language sql set search_path to '' as $$ select menu_internal.keluarkan_titipan(p_menu, p_arsip_menu) $$;
revoke all on function public.keluarkan_titipan(uuid, boolean) from public, anon;
grant execute on function public.keluarkan_titipan(uuid, boolean) to authenticated;

-- Data: Tumbler 650ml bukan titipan (tumbler di Catatan Harian hanya metode wadah). Belum pernah terjual → dikeluarkan dan diarsipkan.
do $$
declare m uuid := 'f4e4ce55-63a5-4f2f-aaaa-7452187cb828'; b barang_titipan;
begin
  if not exists (select 1 from menu where id = m and titipan) then return; end if;
  if exists (select 1 from item_transaksi where menu_id = m) then raise notice 'Tumbler sudah terjual, dilewati'; return; end if;
  for b in select bt.* from barang_titipan bt join isi_titipan i on i.barang_id = bt.id where i.menu_id = m loop
    delete from isi_titipan where menu_id = m and barang_id = b.id;
    if not exists (select 1 from isi_titipan where barang_id = b.id) and not exists (select 1 from titipan_masuk where barang_id = b.id) then
      insert into log_aktivitas(aksi, entitas, entitas_id, nilai_lama) values ('hapus_barang_titipan', 'barang_titipan', b.id::text, to_jsonb(b));
      delete from barang_titipan where id = b.id;
    end if;
  end loop;
  insert into log_aktivitas(aksi, entitas, entitas_id, nilai_lama, nilai_baru)
  select 'keluarkan_titipan', 'menu', m::text, jsonb_build_object('aktif', aktif, 'harga_titip', harga_titip), '{"menu_diarsipkan":true,"alasan":"Tumbler hanya metode wadah, bukan titipan"}'::jsonb from menu where id = m;
  update menu set titipan = false, aktif = false where id = m;
end $$;
