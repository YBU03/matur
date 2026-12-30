-- A trusted server-side worker performs manual Storage deletion after the
-- authenticated Admin RPC has created an exact, short-lived audit grant.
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
     or (not (l.nilai_baru->>'otomatis')::boolean and l.pengguna_id is not null and coalesce(auth.jwt()->>'role','')='service_role')
    )
  ) then raise exception 'Foto absensi hanya dapat dihapus melalui proses pembersihan yang tercatat';end if;
 end if;
 return old;
end $$;
revoke all on function matur_internal.jaga_foto_absensi() from public,anon,authenticated;
