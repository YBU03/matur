-- Keluar otomatis halaman admin setelah mode hemat N menit (default 5; 0 = mati). POS/kasir/antrean tidak ikut.
update public.perusahaan set mode_hemat = mode_hemat || '{"keluar_menit":5}'::jsonb where not (mode_hemat ? 'keluar_menit');
alter table public.perusahaan alter column mode_hemat set default '{"aktif":true,"menit":10,"tenang_mulai":2,"tenang_selesai":6,"keluar_menit":5}'::jsonb;

create or replace function public.setelan_mode_hemat() returns jsonb
language sql stable security definer set search_path = '' as $$
  select '{"aktif":true,"menit":10,"tenang_mulai":2,"tenang_selesai":6,"keluar_menit":5}'::jsonb
    || coalesce((select mode_hemat from public.perusahaan order by id limit 1), '{}'::jsonb)
$$;

create or replace function public.atur_mode_hemat(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; lama jsonb;
begin
  if auth.uid() is null or not public.punya_peran('{owner,admin_pusat}') then raise exception 'Hanya Owner/Admin Pusat'; end if;
  if jsonb_typeof(p->'aktif') <> 'boolean' then raise exception 'Isian aktif tidak valid'; end if;
  if (p->>'menit')::int not between 2 and 120 then raise exception 'Lama menunggu 2–120 menit'; end if;
  if (p->>'tenang_mulai')::int not between 0 and 23 or (p->>'tenang_selesai')::int not between 0 and 23 then raise exception 'Jam tenang 0–23'; end if;
  if coalesce((p->>'keluar_menit')::int, 5) not between 0 and 240 then raise exception 'Keluar otomatis 0–240 menit'; end if;
  v := jsonb_build_object('aktif', (p->>'aktif')::boolean, 'menit', (p->>'menit')::int,
       'tenang_mulai', (p->>'tenang_mulai')::int, 'tenang_selesai', (p->>'tenang_selesai')::int,
       'keluar_menit', coalesce((p->>'keluar_menit')::int, 5));
  select mode_hemat into lama from public.perusahaan order by id limit 1;
  update public.perusahaan set mode_hemat = v where true;
  insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
  values (auth.uid(), 'atur_mode_hemat', 'perusahaan', 'mode_hemat', lama, v);
  return v;
end $$;
