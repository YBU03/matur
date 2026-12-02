-- Invalidation metadata only: no sales, customer, or payment payload is published.
set local lock_timeout='3s';
create table public.sinyal_dashboard (
 outlet_id uuid primary key references public.outlet(id) on delete cascade,
 revisi bigint not null default 1,
 gudang_revisi bigint not null default 0,
 berubah_at timestamptz not null default now()
);
alter table public.sinyal_dashboard enable row level security;
revoke all on public.sinyal_dashboard from public,anon,authenticated;
grant select on public.sinyal_dashboard to authenticated;
create policy baca on public.sinyal_dashboard for select to authenticated using (
 public.boleh_outlet(outlet_id) or exists(
 select 1 from public.penugasan p join public.pengguna u on u.id=p.pengguna_id
 where p.pengguna_id=(select auth.uid()) and u.status='aktif'
 and (p.peran='marketing' and p.outlet_id is null or p.peran='pemantau_pos' and (p.outlet_id is null or p.outlet_id=sinyal_dashboard.outlet_id))
 ));
create function public.sidik_dashboard() returns text language sql stable security invoker set search_path='' as $$
 select md5(public.tgl_op(now())::text || ':' || coalesce(string_agg(s.outlet_id::text||':'||s.revisi::text,',' order by s.outlet_id),''))
 from public.sinyal_dashboard s;
$$;
revoke all on function public.sidik_dashboard() from public,anon;
grant execute on function public.sidik_dashboard() to authenticated;

create function matur_internal.sinyal_dashboard() returns trigger language plpgsql security definer set search_path='' as $$
declare baru uuid; lama uuid; o uuid;
begin
 if tg_argv[0]='global' then
  for o in select id from public.outlet order by id loop
   insert into public.sinyal_dashboard(outlet_id) values(o)
   on conflict(outlet_id) do update set revisi=public.sinyal_dashboard.revisi+1,gudang_revisi=public.sinyal_dashboard.gudang_revisi+1,berubah_at=clock_timestamp();
  end loop;
  return null;
 end if;
 if tg_argv[0]='outlet' then
  if tg_op<>'DELETE' then baru:=new.outlet_id; end if;
  if tg_op<>'INSERT' then lama:=old.outlet_id; end if;
  if (tg_op<>'DELETE' and baru is null) or (tg_op<>'INSERT' and lama is null) then
   for o in select id from public.outlet order by id loop
    insert into public.sinyal_dashboard(outlet_id) values(o)
    on conflict(outlet_id) do update set revisi=public.sinyal_dashboard.revisi+1,gudang_revisi=public.sinyal_dashboard.gudang_revisi+1,berubah_at=clock_timestamp();
   end loop;
   return null;
  end if;
 elsif tg_argv[0]='transaksi' then
  if tg_op<>'DELETE' then select outlet_id into baru from public.transaksi where id=new.transaksi_id; end if;
  if tg_op<>'INSERT' then select outlet_id into lama from public.transaksi where id=old.transaksi_id; end if;
 elsif tg_argv[0]='sesi' then
  if tg_op<>'DELETE' then select outlet_id into baru from public.sesi_kas where id=new.sesi_id; end if;
  if tg_op<>'INSERT' then select outlet_id into lama from public.sesi_kas where id=old.sesi_id; end if;
 elsif tg_argv[0]='proyek' then
  if tg_op<>'DELETE' then select outlet_id into baru from public.proyek where id=new.proyek_id; end if;
  if tg_op<>'INSERT' then select outlet_id into lama from public.proyek where id=old.proyek_id; end if;
 end if;
 for o in select distinct x from unnest(array[baru,lama]) x where x is not null order by x loop
  -- Parent deletion may already have removed the outlet's signal by cascade.
  if exists(select 1 from public.outlet where id=o) then
   insert into public.sinyal_dashboard(outlet_id) values(o)
   on conflict(outlet_id) do update set revisi=public.sinyal_dashboard.revisi+1,berubah_at=clock_timestamp();
  end if;
 end loop;
 return null;
end $$;
revoke all on function matur_internal.sinyal_dashboard() from public,anon,authenticated;
create trigger sinyal_dashboard after insert or update or delete on public.transaksi for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.sesi_kas for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.biaya_outlet for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.penjualan_manual for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.produk_keluar for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.belanja_bahan_outlet for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.stok for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.mutasi_stok for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.setelan_stok_outlet for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.kiriman for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.absensi for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.jadwal_shift for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.pengajuan_izin for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.tukar_shift for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.laporan_bulanan for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.perjanjian for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.proyek for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.item_transaksi for each row execute function matur_internal.sinyal_dashboard('transaksi');
create trigger sinyal_dashboard after insert or update or delete on public.pembayaran for each row execute function matur_internal.sinyal_dashboard('transaksi');
create trigger sinyal_dashboard after insert or update or delete on public.revisi_aktual_kas for each row execute function matur_internal.sinyal_dashboard('sesi');
create trigger sinyal_dashboard after insert or update or delete on public.item_rab for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.belanja_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.outlet for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.menu for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.kategori_menu for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.bahan for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.resep for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.pengguna for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.penugasan for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.mitra for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.perusahaan for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.setoran_mitra for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.karyawan for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.laporan_internal for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.kategori_biaya for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.pekerjaan for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.foto_progres for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.desain_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.usulan_tanggal for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.jadwal_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.checklist_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.dokumen_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.komentar_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.catatan_proyek for each row execute function matur_internal.sinyal_dashboard('proyek');
create trigger sinyal_dashboard after insert or update or delete on public.titipan_masuk for each row execute function matur_internal.sinyal_dashboard('outlet');
create trigger sinyal_dashboard after insert or update or delete on public.barang_titipan for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.isi_titipan for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.produsen_titipan for each statement execute function matur_internal.sinyal_dashboard('global');
create trigger sinyal_dashboard after insert or update or delete on public.shift_outlet for each row execute function matur_internal.sinyal_dashboard('outlet');
insert into public.sinyal_dashboard(outlet_id) select id from public.outlet;
alter publication supabase_realtime add table public.sinyal_dashboard;
