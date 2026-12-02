-- Configuration is private; existing 30-day policy remains until Admin confirms a change.
create table retensi_absen_internal.pengaturan (
 id boolean primary key default true check(id), hari integer not null default 30 check(hari in (7,30)),
 jadwal text not null default 'harian' check(jadwal in ('harian','akhir_bulan')), versi integer not null default 1
);
alter table retensi_absen_internal.pengaturan enable row level security;
revoke all on retensi_absen_internal.pengaturan from public,anon,authenticated;
insert into retensi_absen_internal.pengaturan(id) values(true);
create function retensi_absen_internal.layak(waktu timestamptz, saat timestamptz default now()) returns boolean
language sql stable security definer set search_path='' as $$
 select waktu < saat-make_interval(days=>hari) and (jadwal='harian' or
 (saat at time zone 'Asia/Jakarta')::date >= ((date_trunc('month',saat at time zone 'Asia/Jakarta')+interval '1 month'-interval '1 day')::date-7))
 from retensi_absen_internal.pengaturan where id
$$;
revoke all on function retensi_absen_internal.layak(timestamptz,timestamptz) from public,anon,authenticated;
create function retensi_absen_internal.pengaturan_retensi_foto(p_hari integer default null,p_jadwal text default null,p_versi integer default null,p_simpan boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg retensi_absen_internal.pengaturan; n bigint:=0; ukuran numeric:=0; pratinjau boolean:=p_hari is not null;
begin
 perform retensi_absen_internal.otorisasi(false,null);
 select * into cfg from retensi_absen_internal.pengaturan where id for update;
 if p_hari is null then p_hari:=cfg.hari;end if;
 if p_jadwal is null then p_jadwal:=cfg.jadwal;end if;
 if p_hari not in (7,30) or p_jadwal not in ('harian','akhir_bulan') then raise exception 'Pilihan retensi tidak valid';end if;
 if p_simpan then
  if p_versi is distinct from cfg.versi then raise exception 'Pengaturan berubah. Muat ulang dan periksa kembali';end if;
  update retensi_absen_internal.pengaturan set hari=p_hari,jadwal=p_jadwal,versi=versi+1 where id;
  insert into public.log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_baru)
  values(auth.uid(),'atur_retensi_foto','storage.absensi.retensi','pengaturan',jsonb_build_object('hari_lama',cfg.hari,'jadwal_lama',cfg.jadwal,'hari',p_hari,'jadwal',p_jadwal));
  cfg.versi:=cfg.versi+1;
 end if;
 if pratinjau and not p_simpan then
 select count(*),coalesce(sum((metadata->>'size')::bigint),0) into n,ukuran from storage.objects
 where bucket_id='absensi' and created_at<now()-make_interval(days=>p_hari);
 end if;
 return jsonb_build_object('hari',p_hari,'jadwal',p_jadwal,'versi',cfg.versi,'jumlah',n,'bytes',ukuran);
end $$;
revoke all on function retensi_absen_internal.pengaturan_retensi_foto(integer,text,integer,boolean) from public,anon;
grant usage on schema retensi_absen_internal to authenticated;
grant execute on function retensi_absen_internal.pengaturan_retensi_foto(integer,text,integer,boolean) to authenticated;
create function public.pengaturan_retensi_foto(p_hari integer default null,p_jadwal text default null,p_versi integer default null,p_simpan boolean default false) returns jsonb
language sql security invoker set search_path='' as $$
 select retensi_absen_internal.pengaturan_retensi_foto(p_hari,p_jadwal,p_versi,p_simpan)
$$;
revoke all on function public.pengaturan_retensi_foto(integer,text,integer,boolean) from public,anon;
grant execute on function public.pengaturan_retensi_foto(integer,text,integer,boolean) to authenticated;
create or replace function public.antrean_foto_absen_bersih(p_kunci text) returns text[]
language plpgsql security definer set search_path='' as $$
begin
 perform retensi_absen_internal.otorisasi(true,p_kunci);
 return array(select name from storage.objects where bucket_id='absensi' and retensi_absen_internal.layak(created_at) order by created_at,name limit 100);
end $$;
revoke all on function public.antrean_foto_absen_bersih(text) from public,anon,authenticated;
grant execute on function public.antrean_foto_absen_bersih(text) to service_role;

create or replace function public.foto_absen_siapkan_hapus(p_paths text[],p_otomatis boolean default false,p_kunci text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare files jsonb; bid uuid:=pg_catalog.gen_random_uuid();
begin
 perform retensi_absen_internal.otorisasi(p_otomatis,p_kunci);
 if coalesce(cardinality(p_paths),0) not between 1 and 100 then raise exception 'Pilih 1–100 foto';end if;
 select coalesce(jsonb_agg(jsonb_build_object('path',name,'bytes',coalesce((metadata->>'size')::bigint,0),'created_at',created_at)),'[]') into files from storage.objects where bucket_id='absensi' and name=any(p_paths) and (not p_otomatis or retensi_absen_internal.layak(created_at));
 if jsonb_array_length(files)=0 then return jsonb_build_object('id',null,'files',files);end if;
 insert into public.log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_baru) values(auth.uid(),'hapus_foto_absen_dimulai','storage.absensi',bid::text,jsonb_build_object('status','menunggu','otomatis',p_otomatis,'jumlah',jsonb_array_length(files),'files',files));
 return jsonb_build_object('id',bid,'files',files);
end $$;
revoke all on function public.foto_absen_siapkan_hapus(text[],boolean,text) from public,anon;
grant execute on function public.foto_absen_siapkan_hapus(text[],boolean,text) to authenticated,service_role;

-- Preserve the evidence guard; allow only short-lived, audited cleanup grants.
create or replace function matur_internal.jaga_foto_absensi() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.bucket_id='absensi' and exists(select 1 from public.absensi where masuk_foto=old.name or pulang_foto=old.name) then
  if not exists(
   select 1 from public.log_aktivitas l
   where l.entitas='storage.absensi' and l.aksi='hapus_foto_absen_dimulai'
    and l.nilai_baru->>'status'='menunggu' and l.waktu>now()-interval '15 minutes'
    and l.nilai_baru->'files' @> jsonb_build_array(jsonb_build_object('path',old.name))
    and (
     ((l.nilai_baru->>'otomatis')::boolean and l.pengguna_id is null and coalesce(auth.jwt()->>'role','')='service_role' and retensi_absen_internal.layak(old.created_at))
     or (not (l.nilai_baru->>'otomatis')::boolean and l.pengguna_id=auth.uid() and public.punya_peran('{owner,admin_pusat}'))
    )
  ) then raise exception 'Foto absensi hanya dapat dihapus melalui proses pembersihan yang tercatat';end if;
 end if;
 return old;
end $$;
revoke all on function matur_internal.jaga_foto_absensi() from public,anon,authenticated;
create or replace function retensi_absen_internal.jalankan(dry_run boolean default true) returns bigint
language sql security definer set search_path='' as $$
 select net.http_post(url:='https://qocejvxjfrmlpnejtcwh.supabase.co/functions/v1/retensi-foto-absen',headers:=jsonb_build_object('Content-Type','application/json','x-cleanup-secret',(select decrypted_secret from vault.decrypted_secrets where name='retensi_foto_absen_secret')),body:=jsonb_build_object('dry_run',dry_run),timeout_milliseconds:=120000)
 where exists(select 1 from retensi_absen_internal.pengaturan where jadwal='harian' or (now() at time zone 'Asia/Jakarta')::date >= ((date_trunc('month',now() at time zone 'Asia/Jakarta')+interval '1 month'-interval '1 day')::date-7))
$$;
revoke all on function retensi_absen_internal.jalankan(boolean) from public,anon,authenticated;
