-- File foto saja: catatan absensi tidak dihapus. Jadwal 03.00 WIB, batas 30 hari.
create schema if not exists retensi_absen_internal;
revoke all on schema retensi_absen_internal from public,anon,authenticated;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'retensi_foto_absen_secret')
where not exists(select 1 from vault.secrets where name='retensi_foto_absen_secret');
create function retensi_absen_internal.otorisasi(otomatis boolean,kunci text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if otomatis then
  if coalesce(auth.jwt()->>'role','')<>'service_role' or coalesce(length(kunci),0)<>64 or not exists(select 1 from vault.decrypted_secrets where name='retensi_foto_absen_secret' and decrypted_secret=kunci) then raise exception 'Tidak diizinkan' using errcode='42501';end if;
 elsif auth.uid() is null or not public.punya_peran('{owner,admin_pusat}') then raise exception 'Tidak diizinkan' using errcode='42501';end if;
end $$;
revoke all on function retensi_absen_internal.otorisasi(boolean,text) from public,anon,authenticated;

create function public.daftar_foto_absen_hapus(d date,a date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare hasil jsonb;
begin
 perform retensi_absen_internal.otorisasi(false,null);
 if d is null or a is null or d>a or a-d>366 or a>(now() at time zone 'Asia/Jakarta')::date then raise exception 'Pilih rentang tanggal yang valid, maksimal 366 hari sampai hari ini';end if;
 select jsonb_build_object('jumlah',count(*),'bytes',coalesce(sum((metadata->>'size')::bigint),0)) into hasil from storage.objects where bucket_id='absensi' and created_at>=d::timestamp at time zone 'Asia/Jakarta' and created_at<(a+1)::timestamp at time zone 'Asia/Jakarta';
 return hasil || jsonb_build_object('files',coalesce((select jsonb_agg(x) from (
  select s.name path,s.created_at,coalesce((s.metadata->>'size')::bigint,0) bytes,coalesce(u.nama,'Unggahan belum terhubung') nama,coalesce(ot.nama,'—') outlet
  from storage.objects s left join lateral(select x.pengguna_id,x.outlet_id from public.absensi x where x.masuk_foto=s.name or x.pulang_foto=s.name limit 1) ab on true
  left join public.pengguna u on u.id=ab.pengguna_id left join public.outlet ot on ot.id=ab.outlet_id
  where s.bucket_id='absensi' and s.created_at>=d::timestamp at time zone 'Asia/Jakarta' and s.created_at<(a+1)::timestamp at time zone 'Asia/Jakarta' order by s.created_at,s.name limit 100
 )x),'[]'::jsonb),'riwayat',coalesce((select jsonb_agg(x) from (select l.waktu,l.aksi,l.nilai_baru->>'status' status,l.nilai_baru->>'jumlah' jumlah,l.nilai_baru->>'otomatis' otomatis,u.nama from public.log_aktivitas l left join public.pengguna u on u.id=l.pengguna_id where l.entitas='storage.absensi' order by l.waktu desc limit 20)x),'[]'::jsonb));
end $$;
revoke all on function public.daftar_foto_absen_hapus(date,date) from public,anon;
grant execute on function public.daftar_foto_absen_hapus(date,date) to authenticated;

create function public.antrean_foto_absen_bersih(p_kunci text) returns text[]
language plpgsql security definer set search_path='' as $$
begin
 perform retensi_absen_internal.otorisasi(true,p_kunci);
 return array(select name from storage.objects where bucket_id='absensi' and created_at<now()-interval '30 days' order by created_at,name limit 100);
end $$;
revoke all on function public.antrean_foto_absen_bersih(text) from public,anon,authenticated;
grant execute on function public.antrean_foto_absen_bersih(text) to service_role;

create function public.foto_absen_siapkan_hapus(p_paths text[],p_otomatis boolean default false,p_kunci text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare files jsonb; bid uuid:=pg_catalog.gen_random_uuid();
begin
 perform retensi_absen_internal.otorisasi(p_otomatis,p_kunci);
 if coalesce(cardinality(p_paths),0) not between 1 and 100 then raise exception 'Pilih 1–100 foto';end if;
 select coalesce(jsonb_agg(jsonb_build_object('path',name,'bytes',coalesce((metadata->>'size')::bigint,0),'created_at',created_at)),'[]') into files from storage.objects where bucket_id='absensi' and name=any(p_paths) and (not p_otomatis or created_at<now()-interval '30 days');
 if jsonb_array_length(files)=0 then return jsonb_build_object('id',null,'files',files);end if;
 insert into public.log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_baru) values(auth.uid(),'hapus_foto_absen_dimulai','storage.absensi',bid::text,jsonb_build_object('status','menunggu','otomatis',p_otomatis,'jumlah',jsonb_array_length(files),'files',files));
 return jsonb_build_object('id',bid,'files',files);
end $$;
revoke all on function public.foto_absen_siapkan_hapus(text[],boolean,text) from public,anon;
grant execute on function public.foto_absen_siapkan_hapus(text[],boolean,text) to authenticated,service_role;

create function public.foto_absen_selesaikan_hapus(p_id uuid,p_berhasil boolean,p_kunci text default null) returns void
language plpgsql security definer set search_path='' as $$
declare otomatis boolean;
begin
 select coalesce((nilai_baru->>'otomatis')::boolean,false) into otomatis from public.log_aktivitas where entitas='storage.absensi' and entitas_id=p_id::text and (pengguna_id=auth.uid() or pengguna_id is null);
 if not found then raise exception 'Proses tidak ditemukan';end if;
 perform retensi_absen_internal.otorisasi(otomatis,p_kunci);
 update public.log_aktivitas set aksi=case when p_berhasil then 'hapus_foto_absen' else 'hapus_foto_absen_gagal' end,nilai_baru=nilai_baru||jsonb_build_object('status',case when p_berhasil then 'selesai' else 'gagal' end,'selesai_at',now()) where entitas='storage.absensi' and entitas_id=p_id::text;
end $$;
revoke all on function public.foto_absen_selesaikan_hapus(uuid,boolean,text) from public,anon;
grant execute on function public.foto_absen_selesaikan_hapus(uuid,boolean,text) to authenticated,service_role;

create policy absensi_admin_baca_file on storage.objects for select to authenticated using(bucket_id='absensi' and public.punya_peran('{owner,admin_pusat}'));
create policy absensi_admin_hapus_file on storage.objects for delete to authenticated using(bucket_id='absensi' and public.punya_peran('{owner,admin_pusat}'));

create function retensi_absen_internal.jalankan(dry_run boolean default true) returns bigint
language sql security definer set search_path='' as $$
 select net.http_post(url:='https://qocejvxjfrmlpnejtcwh.supabase.co/functions/v1/retensi-foto-absen',headers:=jsonb_build_object('Content-Type','application/json','x-cleanup-secret',(select decrypted_secret from vault.decrypted_secrets where name='retensi_foto_absen_secret')),body:=jsonb_build_object('dry_run',dry_run),timeout_milliseconds:=120000)
$$;
revoke all on function retensi_absen_internal.jalankan(boolean) from public,anon,authenticated;
select cron.schedule('bersihkan-foto-absen-30-hari','0 20 * * *','select retensi_absen_internal.jalankan(false)');
