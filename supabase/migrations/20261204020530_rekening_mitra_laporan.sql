-- Rekening pembayaran milik mitra disimpan pada profil mitra, terpisah dari
-- rekening sewa pada perjanjian. Akunting dapat memperbaruinya dari form laporan.
alter table public.mitra
  add column if not exists bank text,
  add column if not exists no_rekening text,
  add column if not exists atas_nama text;

create schema if not exists rekening_mitra_internal;
revoke all on schema rekening_mitra_internal from public, anon;
grant usage on schema rekening_mitra_internal to authenticated;

create or replace function rekening_mitra_internal.simpan_laporan(
  p_outlet uuid,
  p_bank text,
  p_nomor text,
  p_nama text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  mid uuid;
  v_bank text := nullif(trim(coalesce(p_bank, '')), '');
  v_nomor text := regexp_replace(coalesce(p_nomor, ''), '\s', '', 'g');
  v_nama text := nullif(trim(coalesce(p_nama, '')), '');
begin
  if uid is null or not public.punya_peran('{owner,admin_pusat,finance}') then
    raise exception 'Tidak diizinkan';
  end if;
  if p_outlet is null then raise exception 'Outlet tidak valid'; end if;
  if not ((v_bank is null and v_nomor = '' and v_nama is null)
     or (length(coalesce(v_bank, '')) between 2 and 80
         and v_nomor ~ '^[0-9]{6,34}$'
         and length(coalesce(v_nama, '')) between 2 and 120)) then
    raise exception 'Isi nama bank, nomor rekening 6–34 angka, dan nama pemilik';
  end if;
  select pj.mitra_id into mid
  from public.perjanjian pj
  where pj.outlet_id = p_outlet and pj.mode = 'asli' and pj.deleted_at is null
  order by pj.id limit 1;
  if mid is null then raise exception 'Outlet belum terhubung ke data mitra'; end if;
  update public.mitra
  set bank = v_bank,
      no_rekening = nullif(v_nomor, ''),
      atas_nama = v_nama
  where id = mid;
  if not found then raise exception 'Data mitra tidak ditemukan'; end if;
end $$;
revoke all on function rekening_mitra_internal.simpan_laporan(uuid,text,text,text) from public, anon, authenticated;
grant execute on function rekening_mitra_internal.simpan_laporan(uuid,text,text,text) to authenticated;

create or replace function public.simpan_rekening_mitra_laporan(
  p_outlet uuid,
  p_bank text,
  p_nomor text,
  p_nama text
) returns void
language sql security invoker set search_path = '' as $$
  select rekening_mitra_internal.simpan_laporan(p_outlet,p_bank,p_nomor,p_nama)
$$;
revoke all on function public.simpan_rekening_mitra_laporan(uuid,text,text,text) from public, anon;
grant execute on function public.simpan_rekening_mitra_laporan(uuid,text,text,text) to authenticated;
