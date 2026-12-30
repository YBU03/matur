-- Analisis Menu & Jam (hanya baca): kuantitas per menu/varian, rekap menu terpilih per hari, jam ramai.
-- Akses & outlet sama dengan analisis_penjualan (owner/admin_pusat/finance/hrd/marketing, outlet tampil dashboard).
-- HPP hanya untuk Owner/Admin Pusat/Finance/HRD; Marketing-only tidak menerima HPP.
create or replace function marketing_internal.analisis_menu_jam(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  ids uuid[]; daftar jsonb; pilih uuid[]; menu_pilih uuid[];
  a date := (p->>'dari')::date; b date := (p->>'sampai')::date; kini date := public.tgl_op(now());
  boleh_hpp boolean := public.punya_peran('{owner,admin_pusat,finance,hrd}');
  hasil jsonb;
begin
  if auth.uid() is null or not exists(select 1 from public.pengguna where id=auth.uid() and status='aktif')
   or not public.punya_peran('{owner,admin_pusat,finance,hrd,marketing}') then raise exception 'Tidak diizinkan'; end if;
  select array_agg(x.id), coalesce(jsonb_agg(jsonb_build_object('id',x.id,'nama',x.nama) order by x.nama),'[]') into ids, daftar
  from public.outlet x where x.deleted_at is null and x.tampil_dashboard_pos and exists(
    select 1 from public.penugasan t where t.pengguna_id=auth.uid() and t.peran in ('owner','admin_pusat','finance','hrd','marketing') and (t.outlet_id is null or t.outlet_id=x.id));
  select array_agg(v::uuid) into pilih from jsonb_array_elements_text(coalesce(p->'outlet_ids','[]')) v;
  if coalesce(cardinality(pilih),0)=0 then pilih := ids; end if;
  if not pilih <@ coalesce(ids,'{}') then raise exception 'Outlet tidak diizinkan'; end if;
  if a is null or b is null or b<a or b-a>399 then raise exception 'Periode tidak valid (maksimal 400 hari)'; end if;
  b := least(b, kini);
  select array_agg(v::uuid) into menu_pilih from jsonb_array_elements_text(coalesce(p->'menu_ids','[]')) v;
  if coalesce(cardinality(menu_pilih),0)>200 then raise exception 'Maksimal 200 menu'; end if;

  with tx as materialized (
    select t.id, t.outlet_id, t.total, public.tgl_op(t.created_at) tanggal,
           extract(hour from t.created_at at time zone 'Asia/Jakarta')::int jam
    from public.transaksi t
    where t.outlet_id = any(pilih) and t.mode='asli' and t.status='lunas'
      and t.created_at >= public.awal_op(a) and t.created_at < public.awal_op(b+1)
      and (coalesce(p->>'kanal','')='' or t.kanal::text = p->>'kanal')
  ), it as materialized (
    select tx.tanggal, tx.outlet_id, x.menu_id, x.nama, x.qty, x.qty * x.harga omzet, coalesce(x.hpp_teoritis,0) * x.qty hpp,
           coalesce((select string_agg(v.nama, ', ' order by v.grup, v.nama) from public.varian v where v.id = any(x.varian_ids)), '') varian,
           tx.id transaksi_id
    from tx join public.item_transaksi x on x.transaksi_id = tx.id
  ), menu_info as (
    select m.id, coalesce(k.nama, 'Tanpa kategori') kategori, coalesce(i.nama, m.nama) induk
    from public.menu m left join public.kategori_menu k on k.id = m.kategori_id left join public.menu i on i.id = m.induk_id
    where m.id in (select distinct menu_id from it)
  )
  select jsonb_build_object(
    'dari', a, 'sampai', b, 'outlets', daftar, 'hpp', boleh_hpp,
    'menu', coalesce((select jsonb_agg(r order by r.qty desc, r.nama) from (
        select it.menu_id, max(it.nama) nama, max(mi.kategori) kategori, max(mi.induk) induk, sum(it.qty) qty, sum(it.omzet) omzet,
               case when boleh_hpp then sum(it.hpp) end hpp, count(distinct it.transaksi_id) transaksi,
               (select jsonb_agg(jsonb_build_object('varian', v.varian, 'qty', v.qty) order by v.qty desc)
                  from (select i2.varian, sum(i2.qty) qty from it i2 where i2.menu_id = it.menu_id group by i2.varian) v) varian,
               (select jsonb_object_agg(o.outlet_id, o.qty) from (select i3.outlet_id, sum(i3.qty) qty from it i3 where i3.menu_id = it.menu_id group by 1) o) per_outlet
        from it left join menu_info mi on mi.id = it.menu_id group by it.menu_id) r), '[]'),
    'harian', case when coalesce(cardinality(menu_pilih),0)=0 then '[]'::jsonb else coalesce((select jsonb_agg(h order by h.tanggal, h.menu_id) from (
        select it.tanggal, it.menu_id, it.outlet_id, sum(it.qty) qty, sum(it.omzet) omzet
        from it where it.menu_id = any(menu_pilih) group by 1,2,3) h), '[]') end,
    'jam', coalesce((select jsonb_agg(j order by j.jam) from (
        select tx.jam, count(*) transaksi, sum(tx.total) omzet, count(distinct tx.tanggal) hari from tx group by 1) j), '[]'),
    'hari_jam', coalesce((select jsonb_agg(j) from (
        select extract(isodow from tx.tanggal)::int hari, tx.jam, count(*) transaksi, sum(tx.total) omzet from tx group by 1,2) j), '[]'),
    'tanggal_jam', coalesce((select jsonb_agg(j order by j.tanggal, j.jam) from (
        select tx.tanggal, tx.jam, count(*) transaksi, sum(tx.total) omzet from tx group by 1,2) j), '[]'),
    'jumlah_hari', (select count(distinct tanggal) from tx),
    'jumlah_hari_minggu', (select jsonb_object_agg(d, n) from (select extract(isodow from tanggal)::int d, count(distinct tanggal) n from tx group by 1) z)
  ) into hasil;
  return hasil;
end $$;

create or replace function public.analisis_menu_jam(p jsonb) returns jsonb
language sql stable set search_path = '' as $$ select marketing_internal.analisis_menu_jam(p) $$;
revoke all on function marketing_internal.analisis_menu_jam(jsonb) from public, anon;
revoke all on function public.analisis_menu_jam(jsonb) from public, anon;
grant execute on function public.analisis_menu_jam(jsonb) to authenticated;
grant execute on function marketing_internal.analisis_menu_jam(jsonb) to authenticated;
