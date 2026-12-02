-- Read-only analytics extension; preserves existing authorization and transaction data.
create or replace function marketing_internal.analisis_penjualan(p jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 ids uuid[]; daftar jsonb; o uuid := nullif(p->>'outlet','')::uuid;
 a date := (p->>'dari')::date; b date := (p->>'sampai')::date;
 hari int[]; ja time := coalesce(nullif(p->>'jam_mulai',''),'00:00')::time;
 jb time := coalesce(nullif(p->>'jam_selesai',''),'00:00')::time;
 semua boolean := coalesce((p->>'semua_jam')::boolean,true);
 b_diminta date := (p->>'sampai')::date; kini date := public.tgl_op(now());
 campaign_ids text[];
 halaman int := coalesce((p->>'halaman')::int,0); sidik text; hasil jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.pengguna where id=auth.uid() and status='aktif')
 or not public.punya_peran('{owner,admin_pusat,finance,hrd,marketing}') then raise exception 'Tidak diizinkan'; end if;
 select array_agg(x.id),coalesce(jsonb_agg(jsonb_build_object('id',x.id,'nama',x.nama) order by x.nama),'[]') into ids,daftar
 from public.outlet x where x.deleted_at is null and x.tampil_dashboard_pos and exists(
 select 1 from public.penugasan t where t.pengguna_id=auth.uid() and t.peran in ('owner','admin_pusat','finance','hrd','marketing') and (t.outlet_id is null or t.outlet_id=x.id));
 if o is not null and not coalesce(o=any(ids),false) then raise exception 'Outlet tidak diizinkan'; end if;
 if a is null or b is null or b<a or b-a>399 or halaman<0 or halaman>100000 then raise exception 'Periode / halaman tidak valid (maksimal 400 hari)'; end if;
 select array_agg(distinct v) into campaign_ids from jsonb_array_elements_text(coalesce(p->'campaign_ids','[]')) v;
 if coalesce(cardinality(campaign_ids),0)>100 then raise exception 'Maksimal 100 campaign'; end if;
 b:=least(b,kini);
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
 and (not coalesce((p->>'hanya_campaign')::boolean,false) or (promo_snapshot is not null and (coalesce(cardinality(campaign_ids),0)=0 or coalesce(promo_snapshot->>'id',promo_snapshot->>'promo_id')=any(campaign_ids))))
 ), baris as (
 select * from cocok order by created_at,id limit 500 offset halaman*500
 )
 select jsonb_build_object('outlet',daftar,'sidik',sidik,'jumlah',(select count(*) from cocok),
 'tanpa_jam',(select count(*) from dasar where sumber_penjualan is not null and not semua),
 'hari',(select count(*) from generate_series(a,b,interval '1 day') d where extract(isodow from d)::int=any(hari)),
 'periode',jsonb_build_object('diminta_sampai',b_diminta,'efektif_sampai',case when b>=a then b end,'hari_ini',kini,'belum_selesai',b_diminta>=kini),
 'promo_pilihan',case when halaman=0 then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'nama',r.nama,'mulai',r.mulai,'selesai',r.selesai,'hari',r.hari,'slot',r.slot,'kanal_ids',r.kanal_ids,'outlet_ids',to_jsonb(case when r.semua_outlet then ids else array(select unnest(r.outlet_ids) intersect select unnest(ids)) end),'kuota',r.kuota,'per_menu',r.per_menu,'bersama',r.bersama,'aktif',r.aktif) order by r.mulai desc,r.nama) from promo_internal.promo r where (r.semua_outlet or r.outlet_ids && ids) and (o is null or r.semua_outlet or o=any(r.outlet_ids))),'[]') end,
 'campaign',case when halaman=0 then coalesce((select jsonb_agg(x order by x.nama) from (
 select coalesce(c.promo_snapshot->>'id',c.promo_snapshot->>'promo_id') id,max(c.promo_snapshot->>'nama') nama,count(*) trx,sum(c.subtotal) kotor,sum(c.total) bersih,sum(coalesce((c.promo_snapshot->>'diskon')::numeric,0)) diskon,
 sum(coalesce((c.sumber_penjualan->>'qty')::numeric,(select sum(i.qty) from public.item_transaksi i where i.transaksi_id=c.id),0)) qty
 from cocok c where c.promo_snapshot is not null and (coalesce(cardinality(campaign_ids),0)=0 or coalesce(c.promo_snapshot->>'id',c.promo_snapshot->>'promo_id')=any(campaign_ids)) group by coalesce(c.promo_snapshot->>'id',c.promo_snapshot->>'promo_id')
 ) x),'[]') end,
 'campaign_menu',case when halaman=0 then coalesce((select jsonb_agg(x order by x.campaign,x.menu) from (
 select coalesce(c.promo_snapshot->>'id',c.promo_snapshot->>'promo_id') campaign,max(c.promo_snapshot->>'nama') nama,i.nama menu,sum(i.qty) qty
 from cocok c join public.item_transaksi i on i.transaksi_id=c.id where c.promo_snapshot is not null and (coalesce(cardinality(campaign_ids),0)=0 or coalesce(c.promo_snapshot->>'id',c.promo_snapshot->>'promo_id')=any(campaign_ids)) group by coalesce(c.promo_snapshot->>'id',c.promo_snapshot->>'promo_id'),i.nama
 ) x),'[]') end,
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
