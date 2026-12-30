-- Posisi kerja per penugasan jadwal (Bar/Kitchen/...) — 22 Des 2026. Hanya keterangan; absensi/gaji tidak berubah.
alter table public.jadwal_shift add column if not exists posisi text;
alter table public.jadwal_shift drop constraint if exists jadwal_shift_posisi_cek;
alter table public.jadwal_shift add constraint jadwal_shift_posisi_cek check (posisi is null or char_length(posisi) between 1 and 40);
alter table public.outlet add column if not exists posisi_jadwal jsonb not null
  default '[{"nama":"Bar","min":1},{"nama":"Kitchen","min":1}]'::jsonb;
comment on column public.outlet.posisi_jadwal is 'Daftar posisi kerja + kebutuhan minimum per shift, mis. [{"nama":"Bar","min":1}]';

-- Penugasan baru (manual/susun otomatis) mewarisi posisi terakhir orang itu di outlet yang sama.
create or replace function jadwal_internal.isi_posisi() returns trigger
language plpgsql security definer set search_path = 'public', 'pg_temp' as $$
begin
  if new.posisi is null then
    select j.posisi into new.posisi from jadwal_shift j
    where j.outlet_id = new.outlet_id and j.pengguna_id = new.pengguna_id and j.posisi is not null
    order by j.tanggal desc, j.created_at desc limit 1;
  end if;
  return new;
end $$;
drop trigger if exists isi_posisi on public.jadwal_shift;
create trigger isi_posisi before insert on public.jadwal_shift for each row execute function jadwal_internal.isi_posisi();

create or replace function public.atur_posisi_jadwal(p_id uuid, p_posisi text) returns jsonb
language plpgsql security definer set search_path = 'public', 'pg_temp' as $$
declare j jadwal_shift;
begin
  select * into j from jadwal_shift where id = p_id for update;
  if j.id is null then raise exception 'Jadwal tidak ditemukan. Muat ulang'; end if;
  if auth.uid() is null or not kelola_sdm(j.outlet_id) then raise exception 'Hanya Owner/HRD atau SPV outlet ini yang dapat mengatur posisi'; end if;
  update jadwal_shift set posisi = nullif(trim(p_posisi), '') where id = p_id;
  insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
  values (auth.uid(), 'atur_posisi_jadwal', 'jadwal_shift', p_id::text, jsonb_build_object('posisi', j.posisi), jsonb_build_object('posisi', nullif(trim(p_posisi), '')));
  return jsonb_build_object('ok', 'Posisi disimpan.');
end $$;
revoke all on function public.atur_posisi_jadwal(uuid, text) from public, anon;
grant execute on function public.atur_posisi_jadwal(uuid, text) to authenticated;

create or replace function public.atur_posisi_outlet(p_outlet uuid, p_posisi jsonb) returns jsonb
language plpgsql security definer set search_path = 'public', 'pg_temp' as $$
declare v jsonb; lama jsonb;
begin
  if auth.uid() is null or not kelola_sdm(p_outlet) then raise exception 'Tidak berwenang untuk outlet ini'; end if;
  if jsonb_typeof(p_posisi) <> 'array' or jsonb_array_length(p_posisi) > 12 then raise exception 'Daftar posisi tidak valid (maks. 12)'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('nama', trim(e->>'nama'), 'min', greatest(0, least(20, coalesce((e->>'min')::int, 0))))), '[]'::jsonb)
  into v from jsonb_array_elements(p_posisi) e where coalesce(trim(e->>'nama'), '') <> '';
  select posisi_jadwal into lama from outlet where id = p_outlet;
  update outlet set posisi_jadwal = v where id = p_outlet;
  insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
  values (auth.uid(), 'atur_posisi_outlet', 'outlet', p_outlet::text, lama, v);
  return jsonb_build_object('ok', 'Daftar posisi disimpan.');
end $$;
revoke all on function public.atur_posisi_outlet(uuid, jsonb) from public, anon;
grant execute on function public.atur_posisi_outlet(uuid, jsonb) to authenticated;

-- Shift Marketing hari ini ikut menampilkan posisi.
create or replace function marketing_internal.jadwal_marketing_hari_ini()
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare hari date:=(now() at time zone 'Asia/Jakarta')::date;
begin
 if not marketing_internal.akses() then raise exception 'Hanya Marketing/Owner/Admin Pusat';end if;
 return jsonb_build_object('tanggal',hari,
 'outlets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nama',nama) order by nama) from public.outlet where mode='asli' and deleted_at is null),'[]'),
 'jadwal',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'outlet_id',o.id,'outlet',o.nama,'nama',u.nama,'jabatan',(select k.jabatan from public.karyawan k where k.pengguna_id=u.id and k.outlet_id=o.id and k.mode='asli' and k.deleted_at is null order by k.id limit 1),'posisi',j.posisi,'shift',s.nama,'jam_mulai',s.jam_mulai,'jam_selesai',s.jam_selesai) order by o.nama,s.jam_mulai,u.nama)
 from public.jadwal_shift j join public.shift_outlet s on s.id=j.shift_id and s.outlet_id=j.outlet_id join public.outlet o on o.id=j.outlet_id join public.pengguna u on u.id=j.pengguna_id
 where j.tanggal=hari and j.status='terbit' and o.mode='asli' and o.deleted_at is null and u.status='aktif'),'[]'));
end $function$;
