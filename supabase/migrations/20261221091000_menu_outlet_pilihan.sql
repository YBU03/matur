-- Menu bersama dengan pilihan outlet (centang). NULL = semua outlet katalog bersama (perilaku lama, semua menu existing).
-- Menu khusus (outlet_id terisi) tidak berubah. Kemasan (anak) selalu mengikuti induknya.
alter table public.menu add column if not exists outlet_ids uuid[];
alter table public.menu drop constraint if exists menu_outlet_ids_cek;
alter table public.menu add constraint menu_outlet_ids_cek check (outlet_ids is null or (cardinality(outlet_ids) between 1 and 200 and outlet_id is null));

create or replace function matur_internal.menu_outlet_ids_ikut_induk() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.induk_id is not null then
    select outlet_ids into new.outlet_ids from menu where id = new.induk_id;
  end if;
  return new;
end $$;
drop trigger if exists menu_outlet_ids_ikut_induk on public.menu;
create trigger menu_outlet_ids_ikut_induk before insert or update of induk_id, outlet_ids on public.menu
  for each row execute function matur_internal.menu_outlet_ids_ikut_induk();

create or replace function matur_internal.menu_outlet_ids_ke_anak() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  update menu set outlet_ids = new.outlet_ids where induk_id = new.id and outlet_ids is distinct from new.outlet_ids;
  return null;
end $$;
drop trigger if exists menu_outlet_ids_ke_anak on public.menu;
create trigger menu_outlet_ids_ke_anak after update of outlet_ids on public.menu
  for each row when (old.outlet_ids is distinct from new.outlet_ids and new.induk_id is null)
  execute function matur_internal.menu_outlet_ids_ke_anak();

create or replace function usaha_internal.menu_boleh(o uuid, m uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.menu x join public.outlet ot on ot.id=o
 where x.id=m and x.mode=ot.mode and ot.deleted_at is null
   and (x.outlet_id=o or (x.outlet_id is null and ot.katalog_bersama and (x.outlet_ids is null or o = any(x.outlet_ids)))))
$$;
revoke all on function usaha_internal.menu_boleh(uuid,uuid) from public,anon,authenticated;

create or replace function matur_internal.katalog_pos(o uuid) returns jsonb
language sql stable security definer set search_path=public,extensions as $$
 with selected as materialized (
  select m.* from menu m join outlet ot on ot.id=o
  where m.mode='asli' and m.mode=ot.mode and ot.deleted_at is null
   and (m.outlet_id=o or (m.outlet_id is null and ot.katalog_bersama and (m.outlet_ids is null or o = any(m.outlet_ids))))
 )
 select jsonb_build_object(
 'menu',(select coalesce(jsonb_object_agg(id::text,jsonb_build_object('langsung',harga_langsung,'ojol',harga_ojol)),'{}') from selected where aktif and deleted_at is null),
 'varian',(select coalesce(jsonb_object_agg(id::text,tambahan_harga),'{}') from varian where mode='asli' and deleted_at is null and menu_id in(select id from selected)),
 'resep_hash',encode(digest(
  coalesce((select jsonb_agg(to_jsonb(r)-'outlet_id' order by r.id)::text from resep r where mode='asli' and deleted_at is null and menu_id in(select id from selected)),'[]')||
  coalesce((select jsonb_agg(jsonb_build_array(id,harga_pokok) order by id)::text from bahan where mode='asli' and deleted_at is null),'[]')||
  coalesce((select jsonb_agg(jsonb_build_array(id,titipan,harga_titip) order by id)::text from selected where deleted_at is null),'[]'),
 'sha256'),'hex')) where auth.uid() is not null
$$;
revoke all on function matur_internal.katalog_pos(uuid) from public,anon,authenticated;
revoke all on function matur_internal.menu_outlet_ids_ikut_induk() from public,anon,authenticated;
revoke all on function matur_internal.menu_outlet_ids_ke_anak() from public,anon,authenticated;
