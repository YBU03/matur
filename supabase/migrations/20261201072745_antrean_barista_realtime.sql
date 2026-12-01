-- Tiny invalidation signal only; never publish customer/payment/transaction payloads.
set local lock_timeout = '3s';
create table public.sinyal_antrean_pos (
  outlet_id uuid primary key references public.outlet(id) on delete cascade,
  revisi bigint not null default 1,
  berubah_at timestamptz not null default now()
);
alter table public.sinyal_antrean_pos enable row level security;
revoke all on public.sinyal_antrean_pos from public, anon, authenticated;
grant select on public.sinyal_antrean_pos to authenticated;
create policy baca on public.sinyal_antrean_pos for select to authenticated
  using (public.boleh_outlet(outlet_id));

create function matur_internal.sinyal_antrean_pos() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o uuid; lama uuid;
begin
  if tg_table_name = 'transaksi' then
    if tg_op <> 'DELETE' and new.mode='asli' and new.status='lunas' then o:=new.outlet_id; end if;
    if tg_op <> 'INSERT' and old.mode='asli' and old.status='lunas' then lama:=old.outlet_id; end if;
  else
    select outlet_id into o from public.transaksi
      where id=case when tg_op='DELETE' then old.transaksi_id else new.transaksi_id end
        and mode='asli' and status='lunas';
    if tg_op='UPDATE' and old.transaksi_id<>new.transaksi_id then
      select outlet_id into lama from public.transaksi where id=old.transaksi_id and mode='asli' and status='lunas';
    end if;
  end if;
  for o in select distinct x from unnest(array[o,lama]) x where x is not null order by x loop
    insert into public.sinyal_antrean_pos(outlet_id) values(o)
    on conflict(outlet_id) do update set revisi=public.sinyal_antrean_pos.revisi+1,berubah_at=clock_timestamp();
  end loop;
  return null;
end $$;
revoke all on function matur_internal.sinyal_antrean_pos() from public,anon,authenticated;
create trigger sinyal_antrean_transaksi after insert or update or delete on public.transaksi
  for each row execute function matur_internal.sinyal_antrean_pos();
create trigger sinyal_antrean_item after insert or update or delete on public.item_transaksi
  for each row execute function matur_internal.sinyal_antrean_pos();
alter publication supabase_realtime add table public.sinyal_antrean_pos;
