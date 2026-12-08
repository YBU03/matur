-- Reimburse is part of one month's report. Transfer is the combined entitlement;
-- recording its payment never inserts another operating expense.
alter table public.laporan_bulanan add column reimburse jsonb not null default '[]';
create schema if not exists laporan_reimburse_internal;
revoke all on schema laporan_reimburse_internal from public,anon,authenticated;

create function laporan_reimburse_internal.validasi(d jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare rows jsonb:=coalesce(d->'reimburse','[]');r jsonb;seen text[]:='{}';j numeric;idx int;g record;amount numeric;
begin
 if rows='null'::jsonb then rows:='[]';end if;
 if jsonb_typeof(rows)<>'array' then raise exception 'Rincian reimburse harus berupa daftar';end if;
 if jsonb_array_length(rows)>100 then raise exception 'Maksimal 100 rincian reimburse';end if;
 for r in select value from jsonb_array_elements(rows) loop
  if jsonb_typeof(r)<>'object' or coalesce(r->>'id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or (r->>'id')=any(seen) then raise exception 'Identitas reimburse tidak valid atau berulang';end if;
  seen:=array_append(seen,r->>'id');
  if coalesce(r->>'tanggal','') !~ '^\d{4}-\d{2}-\d{2}$' or date_trunc('month',(r->>'tanggal')::date) is distinct from (d->>'periode')::date then raise exception 'Tanggal reimburse harus berada dalam bulan laporan';end if;
  if length(trim(coalesce(r->>'keperluan',''))) not between 1 and 200 or length(trim(coalesce(r->>'kategori',''))) not between 1 and 120 or jsonb_typeof(r->'sudah_tercatat') is distinct from 'boolean' then raise exception 'Lengkapi keperluan, kategori dan status biaya reimburse';end if;
  if jsonb_typeof(r->'jumlah') is distinct from 'number' then raise exception 'Nominal reimburse harus angka';end if;
  j:=(r->>'jumlah')::numeric;
  if j<=0 or j>1000000000000 or j<>round(j) then raise exception 'Nominal reimburse tidak valid';end if;
  if coalesce(r->>'penerima_key','') !~ '^transfer:[1-9][0-9]{0,3}$' then raise exception 'Pilih penerima transfer reimburse';end if;
  idx:=split_part(r->>'penerima_key',':',2)::int-1;
  if d->'transfer'->idx is null then raise exception 'Penerima reimburse tidak ditemukan';end if;
  if coalesce(r->>'penerima_nama','')='' or (r->>'penerima_nama') is distinct from coalesce(nullif(d->'transfer'->idx->>'atas_nama',''),d->'transfer'->idx->>'keterangan') then raise exception 'Penerima berubah. Pilih kembali penerima reimburse';end if;
 end loop;
 for g in select x->>'kategori' kategori,sum((x->>'jumlah')::numeric) total from jsonb_array_elements(rows) x group by 1 loop
  select coalesce(sum((b->>'jumlah')::numeric),0) into amount from jsonb_array_elements(d->'beban') b where b->>'nama'=g.kategori;
  if g.total>amount then raise exception 'Reimburse % melebihi biaya operasional kategori ini. Periksa pencatatan agar tidak dobel',g.kategori;end if;
 end loop;
 for g in select x->>'penerima_key' penerima,sum((x->>'jumlah')::numeric) total from jsonb_array_elements(rows) x group by 1 loop
  idx:=split_part(g.penerima,':',2)::int-1;
  if g.total>coalesce((d->'transfer'->idx->>'jumlah')::numeric,0) then raise exception 'Total reimburse melebihi hak transfer penerima';end if;
 end loop;
end $$;

create function laporan_reimburse_internal.jaga() returns trigger
language plpgsql security definer set search_path='' as $$
declare d jsonb;prev jsonb;current_rows jsonb;old_rows jsonb;
begin
 if tg_table_name='laporan_bulanan' then
  new.reimburse:=coalesce(new.reimburse,'[]');
  d:=to_jsonb(new);
  if tg_op='UPDATE' then prev:=to_jsonb(old);end if;
 else
  d:=new.snapshot;
  if tg_op='UPDATE' then prev:=old.snapshot;end if;
 end if;
 current_rows:=coalesce(nullif(d->'reimburse','null'::jsonb),'[]');
 old_rows:=coalesce(nullif(prev->'reimburse','null'::jsonb),'[]');
 if current_rows<>'[]' or current_rows is distinct from old_rows then
  if auth.uid() is null or not public.punya_peran('{owner,admin_pusat,finance}') then raise exception 'Reimburse hanya dikelola Akunting/Pusat';end if;
  perform laporan_reimburse_internal.validasi(d);
  if tg_table_name='laporan_internal' then
   if coalesce(new.isian->'reimburse','[]') is distinct from current_rows then raise exception 'Rincian draft dan laporan reimburse berbeda';end if;
  end if;
  if tg_table_name='laporan_bulanan' then
   if tg_op='UPDATE' and current_rows is distinct from old_rows and exists(select 1 from public.laporan_bayar where laporan_id=new.id and status='tercatat') then
    raise exception 'Laporan sudah memiliki pembayaran. Rekonsiliasi atau batalkan catatan pembayaran terkait sebelum merevisi reimburse';
   end if;
  end if;
 end if;
 return new;
end $$;
create function laporan_reimburse_internal.audit() returns trigger
language plpgsql security definer set search_path='' as $$
declare before_rows jsonb;after_rows jsonb;
begin
 if tg_table_name='laporan_internal' then
  after_rows:=coalesce(new.snapshot->'reimburse','[]');
  if tg_op='UPDATE' then before_rows:=coalesce(old.snapshot->'reimburse','[]');end if;
 else
  after_rows:=coalesce(new.reimburse,'[]');
  if tg_op='UPDATE' then before_rows:=coalesce(old.reimburse,'[]');end if;
 end if;
 before_rows:=coalesce(before_rows,'[]');
 if after_rows is distinct from before_rows then
  insert into public.log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_lama,nilai_baru)
  values(auth.uid(),'revisi_reimburse',tg_table_name,new.outlet_id::text||':'||new.periode::text,before_rows,jsonb_build_object('rincian',after_rows,'periode',new.periode,'outlet_id',new.outlet_id));
 end if;
 return new;
end $$;
revoke all on function laporan_reimburse_internal.audit() from public,anon,authenticated;
create trigger audit_reimburse after insert or update on public.laporan_internal for each row execute function laporan_reimburse_internal.audit();
create trigger audit_reimburse after insert or update on public.laporan_bulanan for each row execute function laporan_reimburse_internal.audit();

revoke all on function laporan_reimburse_internal.validasi(jsonb),laporan_reimburse_internal.jaga() from public,anon,authenticated;
create trigger jaga_reimburse before insert or update on public.laporan_internal for each row execute function laporan_reimburse_internal.jaga();
create trigger jaga_reimburse before insert or update on public.laporan_bulanan for each row execute function laporan_reimburse_internal.jaga();

-- Include reimburse when approving a revised report; keep the original publication
-- function and all its existing optimistic version checks and access controls.
do $patch$
declare d text;patched text;
begin
 d:=pg_get_functiondef('public.setujui_laporan_mitra(uuid,date,timestamp with time zone,boolean)'::regprocedure);
 patched:=regexp_replace(d,'beban\s*=\s*excluded.beban\s*,','beban=excluded.beban, reimburse=excluded.reimburse,','i');
 if patched=d then raise exception 'Publication function changed; review reimburse field propagation';end if;
 execute patched;
end $patch$;
