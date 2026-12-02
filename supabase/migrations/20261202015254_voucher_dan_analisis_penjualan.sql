-- Append-only reservation events; no rewrite of historical transactions or amounts.
create function promo_internal.catatan_reservasi() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or new.status is distinct from old.status then
 insert into public.log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_lama,nilai_baru)
 values(auth.uid(),'reservasi_promo','promo_reservasi',new.id::text,
 case when tg_op='UPDATE' then jsonb_build_object('status',old.status) else '{}'::jsonb end,
 jsonb_build_object('nama',(select nama from promo_internal.promo where id=new.promo_id),'status',new.status,'promo_id',new.promo_id,'outlet_id',new.outlet_id,'transaksi_id',new.transaksi_id,'subtotal',new.subtotal,'diskon',new.diskon,
 'alasan',case when new.status='lepas' then coalesce(nullif(current_setting('matoer.alasan_lepas',true),''),'Pelepasan sistem / klien lama') end));
 end if;
 return new;
end $$;
revoke all on function promo_internal.catatan_reservasi() from public,anon,authenticated;
create trigger catatan_reservasi after insert or update of status on promo_internal.pesanan for each row execute function promo_internal.catatan_reservasi();
create function promo_internal.lepas_tercatat(i uuid,alasan text) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Masuk terlebih dahulu'; end if;
 if alasan not in ('kasir_melepas','keranjang_berubah','respons_usang','halaman_ditutup','harga_berubah') or alasan is null then raise exception 'Alasan pelepasan tidak valid'; end if;
 perform set_config('matoer.alasan_lepas',alasan,true);
 perform promo_internal.lepas(i);
 perform set_config('matoer.alasan_lepas','',true);
end $$;
create function public.lepas_promo_tercatat(i uuid,alasan text) returns void language sql security invoker set search_path='' as $$select promo_internal.lepas_tercatat(i,alasan)$$;
revoke all on function promo_internal.lepas_tercatat(uuid,text),public.lepas_promo_tercatat(uuid,text) from public,anon;
grant execute on function promo_internal.lepas_tercatat(uuid,text),public.lepas_promo_tercatat(uuid,text) to authenticated;

-- Narrow sales-only projection: intentionally excludes HPP, profit and personal data.
create function marketing_internal.analisis_penjualan(p jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 ids uuid[]; daftar jsonb; o uuid := nullif(p->>'outlet','')::uuid;
 a date := (p->>'dari')::date; b date := (p->>'sampai')::date;
 hari int[]; ja time := coalesce(nullif(p->>'jam_mulai',''),'00:00')::time;
 jb time := coalesce(nullif(p->>'jam_selesai',''),'00:00')::time;
 semua boolean := coalesce((p->>'semua_jam')::boolean,true);
 halaman int := coalesce((p->>'halaman')::int,0); sidik text; hasil jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.pengguna where id=auth.uid() and status='aktif')
 or not public.punya_peran('{owner,admin_pusat,finance,hrd,marketing}') then raise exception 'Tidak diizinkan'; end if;
 select array_agg(x.id),coalesce(jsonb_agg(jsonb_build_object('id',x.id,'nama',x.nama) order by x.nama),'[]') into ids,daftar
 from public.outlet x where x.deleted_at is null and x.tampil_dashboard_pos and exists(
 select 1 from public.penugasan t where t.pengguna_id=auth.uid() and t.peran in ('owner','admin_pusat','finance','hrd','marketing') and (t.outlet_id is null or t.outlet_id=x.id));
 if o is not null and not coalesce(o=any(ids),false) then raise exception 'Outlet tidak diizinkan'; end if;
 if a is null or b is null or b<a or b-a>399 or halaman<0 or halaman>100000 then raise exception 'Periode / halaman tidak valid (maksimal 400 hari)'; end if;
 select array_agg(v::int) into hari from jsonb_array_elements_text(coalesce(p->'hari','[1,2,3,4,5,6,7]')) v;
 if coalesce(cardinality(hari),0)=0 or not hari <@ array[1,2,3,4,5,6,7] then raise exception 'Pilih hari yang valid'; end if;
 if not semua and ja=jb then raise exception 'Jam awal dan akhir tidak boleh sama'; end if;
 select md5(coalesce(string_agg(s.outlet_id::text||':'||s.revisi::text,',' order by s.outlet_id),'')) into sidik from public.sinyal_dashboard s where s.outlet_id=any(ids) and (o is null or s.outlet_id=o);
 if p->>'sidik' is not null and p->>'sidik'<>sidik then raise exception 'Data berubah. Tampilkan ulang sebelum mengunduh agar data konsisten.'; end if;
 with dasar as materialized (
 select t.id,t.created_at,t.nomor,t.outlet_id,t.subtotal,t.diskon,t.total,t.kanal,t.sumber_penjualan,t.promo_snapshot,public.tgl_op(t.created_at) tanggal,
 (t.created_at at time zone 'Asia/Jakarta')::time jam
 from public.transaksi t where t.outlet_id=any(ids) and (o is null or t.outlet_id=o)
 and t.mode='asli' and t.status='lunas' and t.created_at>=public.awal_op(a) and t.created_at<public.awal_op(b+1)
 and (coalesce(p->>'kanal','')='' or t.kanal::text=p->>'kanal')
 and extract(isodow from public.tgl_op(t.created_at))::int=any(hari)
 ), cocok as materialized (
 select * from dasar where (semua or (sumber_penjualan is null and (case when ja<jb then jam>=ja and jam<jb else jam>=ja or jam<jb end)))
 and (coalesce(p->>'promo','')='' or promo_snapshot->>'id'=p->>'promo' or promo_snapshot->>'promo_id'=p->>'promo')
 ), baris as (
 select * from cocok order by created_at,id limit 500 offset halaman*500
 )
 select jsonb_build_object('outlet',daftar,'sidik',sidik,'jumlah',(select count(*) from cocok),
 'tanpa_jam',(select count(*) from dasar where sumber_penjualan is not null and not semua),
 'hari',(select count(*) from generate_series(a,b,interval '1 day') d where extract(isodow from d)::int=any(hari)),
 'promo_pilihan',case when halaman=0 then coalesce((select jsonb_agg(x order by x.nama) from (select distinct promo_snapshot->>'id' id,promo_snapshot->>'nama' nama from dasar where promo_snapshot->>'id' is not null) x),'[]') end,
 'ringkasan',case when halaman=0 then (select jsonb_build_object('trx',count(*),'kotor',coalesce(sum(subtotal),0),'diskon',coalesce(sum(diskon),0),'bersih',coalesce(sum(total),0),
 'promo_trx',count(*) filter(where promo_snapshot is not null),'promo_bersih',coalesce(sum(total) filter(where promo_snapshot is not null),0),'promo_diskon',coalesce(sum((promo_snapshot->>'diskon')::numeric),0),
 'qty',coalesce(sum(coalesce((sumber_penjualan->>'qty')::numeric,(select sum(i.qty) from public.item_transaksi i where i.transaksi_id=c.id))),0),
 'tanpa_qty',count(*) filter(where sumber_penjualan->>'qty' is null and not exists(select 1 from public.item_transaksi i where i.transaksi_id=c.id))) from cocok c) end,
 'harian',case when halaman=0 then coalesce((select jsonb_agg(x order by x.tanggal) from (select tanggal,count(*) trx,sum(total) bersih,sum(diskon) diskon from cocok group by tanggal) x),'[]') end,
 'baris',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'waktu',t.created_at,'tanggal',t.tanggal,'nomor',t.nomor,'outlet',(select nama from public.outlet where id=t.outlet_id),'kanal',t.kanal,
 'item',coalesce(t.sumber_penjualan->>'products',(select string_agg(i.qty||'x '||i.nama,', ' order by i.id) from public.item_transaksi i where i.transaksi_id=t.id)),
 'qty',coalesce((t.sumber_penjualan->>'qty')::numeric,(select sum(i.qty) from public.item_transaksi i where i.transaksi_id=t.id)),
 'tanpa_jam',t.sumber_penjualan is not null,'kotor',t.subtotal,'diskon',t.diskon,'bersih',t.total,'promo',t.promo_snapshot->>'nama','diskon_promo',coalesce((t.promo_snapshot->>'diskon')::numeric,0),'cakupan',t.promo_snapshot->>'cakupan') order by t.created_at,t.id) from baris t),'[]')) into hasil;
 return hasil;
end $$;
create function public.analisis_penjualan(p jsonb) returns jsonb language sql stable security invoker set search_path='' as $$select marketing_internal.analisis_penjualan(p)$$;
revoke all on function marketing_internal.analisis_penjualan(jsonb),public.analisis_penjualan(jsonb) from public,anon;
grant execute on function marketing_internal.analisis_penjualan(jsonb),public.analisis_penjualan(jsonb) to authenticated;
