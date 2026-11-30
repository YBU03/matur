-- Read-only campaign analytics. The existing report remains the authorization boundary.
create function promo_internal.performa(o uuid, d date, s date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare report jsonb; transactions jsonb; quotas jsonb;
begin
 if auth.uid() is null then raise exception 'Masuk terlebih dahulu'; end if;
 report := promo_internal.laporan(o,d,s);
 select coalesce(jsonb_agg(v || jsonb_build_object(
  'promo_id',r.promo_id,'outlet_id',r.outlet_id,'kanal',r.keranjang->>'kanal',
  'aturan',r.snapshot->'aturan','rincian',r.rincian,'subtotal_snapshot',r.subtotal,
  'items',coalesce((select jsonb_agg(jsonb_build_object(
    'menu_id',it->>'menu_id','varian_ids',coalesce(it->'varian_ids','[]'::jsonb),
    'nama',coalesce((select t.nama from public.item_transaksi t where t.transaksi_id=r.transaksi_id and t.menu_id=(it->>'menu_id')::uuid order by t.id limit 1),'Menu arsip'),
    'qty',(it->>'qty')::integer,
    'harga',(r.katalog#>>array['menu',it->>'menu_id',case when r.keranjang->>'kanal' in ('gofood','grabfood','shopeefood','tiktok') then 'ojol' else 'langsung' end])::bigint
      + coalesce((select sum((r.katalog#>>array['varian',x])::bigint) from jsonb_array_elements_text(coalesce(it->'varian_ids','[]'::jsonb)) x),0)
   ) order by ord) from jsonb_array_elements(r.keranjang->'items') with ordinality a(it,ord)),'[]'::jsonb)
 ) order by v->>'waktu' desc),'[]'::jsonb) into transactions
 from jsonb_array_elements(report) v join promo_internal.pesanan r on r.transaksi_id=(v->>'id')::uuid;
 -- Targets use CURRENT configuration, explicitly labelled in the UI and exports.
 -- Shared quota consumption is counted across outlets, independently from the sales filter.
 with scopes as (
  select distinct p.id,p.nama,p.kuota,p.cakupan,p.per_menu,p.bersama,p.versi,
    day::date tanggal,case when p.bersama then null::uuid else ol.id end outlet_id,
    case when p.bersama then 'Semua outlet (kuota bersama)' else ol.nama end outlet,
    case when p.per_menu then a->>'menu_id' else 'semua' end menu_id
  from promo_internal.promo p
  cross join lateral generate_series(greatest(d,p.mulai)::timestamp,least(s,p.selesai)::timestamp,interval '1 day') day
  join public.outlet ol on (p.semua_outlet or ol.id=any(p.outlet_ids)) and ol.deleted_at is null
  cross join lateral jsonb_array_elements(case when p.per_menu then p.aturan else '[{}]'::jsonb end) a
  where p.kuota is not null and (o is null or ol.id=o)
    and (promo_internal.pusat() or public.punya_peran('{finance}') or promo_internal.kelola(ol.id))
    and (p.hari is null or extract(isodow from day)::integer=any(p.hari))
 ), used as (
  select x.*,coalesce((select sum(case when x.per_menu then coalesce((r.rincian->>x.menu_id)::integer,0)
    else coalesce((select sum(value::integer) from jsonb_each_text(r.rincian)),0) end)
   from promo_internal.pesanan r join public.transaksi t on t.id=r.transaksi_id
   where r.promo_id=x.id and r.tanggal=x.tanggal and r.status='pakai' and t.status='lunas'
    and (x.bersama or r.outlet_id=x.outlet_id)),0) terpakai
  from scopes x
 ) select coalesce(jsonb_agg(jsonb_build_object('promo_id',id,'promo',nama,'tanggal',tanggal,
  'outlet_id',outlet_id,'outlet',outlet,'menu_id',menu_id,
  'menu',case when per_menu then coalesce((select m.nama from public.menu m where m.id=used.menu_id::uuid),'Menu arsip') else null end,
  'habis_at',(select min(z.waktu) from (
    select t.created_at waktu,sum(case when used.per_menu then coalesce((r.rincian->>used.menu_id)::integer,0)
       else coalesce((select sum(value::integer) from jsonb_each_text(r.rincian)),0) end)
       over(order by t.created_at,t.id rows unbounded preceding) cumulative
    from promo_internal.pesanan r join public.transaksi t on t.id=r.transaksi_id
    where r.promo_id=used.id and r.tanggal=used.tanggal and r.status='pakai' and t.status='lunas'
      and (used.bersama or r.outlet_id=used.outlet_id)
   ) z where z.cumulative>=used.kuota),
  'kuota',kuota,'terpakai',terpakai,'cakupan',cakupan,'versi',versi,'bersama',bersama)
  order by tanggal,nama,outlet,menu_id),'[]'::jsonb) into quotas from used;
 return jsonb_build_object('transaksi',transactions,'kuota',quotas);
end $$;
revoke all on function promo_internal.performa(uuid,date,date) from public,anon,authenticated;
grant execute on function promo_internal.performa(uuid,date,date) to authenticated;
create function public.performa_promo(o uuid,d date,s date) returns jsonb
language sql stable security invoker set search_path='' as $$select promo_internal.performa(o,d,s)$$;
revoke all on function public.performa_promo(uuid,date,date) from public,anon;
grant execute on function public.performa_promo(uuid,date,date) to authenticated;
