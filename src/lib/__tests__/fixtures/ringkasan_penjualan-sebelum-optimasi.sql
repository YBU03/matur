CREATE OR REPLACE FUNCTION public.ringkasan_penjualan(p_outlet uuid, p_dari date, p_sampai date, p_mode mode_data DEFAULT 'asli'::mode_data)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with t as (
    select t.*, (t.created_at at time zone 'Asia/Jakarta') as lokal
    from transaksi t
    where t.status = 'lunas' and t.mode = p_mode
      and (p_outlet is null or t.outlet_id = p_outlet)
      and (p_outlet is not null or exists(select 1 from outlet od where od.id=t.outlet_id and od.tampil_dashboard_pos))
      and t.created_at >= public.awal_op(p_dari)
      and t.created_at <  public.awal_op(p_sampai + 1)
  )
  select jsonb_build_object(
    'kpi', (select jsonb_build_object('omzet', coalesce(sum(total), 0), 'trx', count(*), 'impor_tanpa_rincian', count(*) filter(where sumber_penjualan is not null), 'hpp', coalesce(sum(hpp_teoritis), 0), 'diskon', coalesce(sum(diskon), 0)) from t),
    'harian', coalesce((select jsonb_agg(x order by x.tgl) from (
        select (lokal - public.jam_tutup_buku())::date as tgl, outlet_id, sum(total) as omzet, count(*) as trx from t group by 1, 2) x), '[]'),
    'kanal', coalesce((select jsonb_agg(x order by x.omzet desc) from (
        select kanal, sum(total) as omzet, count(*) as trx from t group by 1) x), '[]'),
    'jam', coalesce((select jsonb_agg(x) from (
        select extract(isodow from lokal - public.jam_tutup_buku())::int as dow, extract(hour from lokal)::int as jam, count(*) as trx from t group by 1, 2) x), '[]'),
    'menu', coalesce((select jsonb_agg(x order by x.qty desc) from (
        select m.nama, sum(i.qty) as qty, sum(i.qty * i.harga) as omzet
        from t join item_transaksi i on i.transaksi_id = t.id join menu m on m.id = i.menu_id
        group by m.id, m.nama) x), '[]'),
    'kategori', coalesce((select jsonb_agg(x order by x.omzet desc) from (
        select coalesce(k.nama, 'Tanpa kategori') as nama, sum(i.qty) as qty, sum(i.qty * i.harga) as omzet
        from t join item_transaksi i on i.transaksi_id = t.id join menu m on m.id = i.menu_id
        left join kategori_menu k on k.id = m.kategori_id
        group by 1) x), '[]'),
    'outlet', coalesce((select jsonb_agg(x order by x.omzet desc) from (
        select t.outlet_id, o.nama, sum(t.total) as omzet, count(*) as trx, sum(t.hpp_teoritis) as hpp
        from t join outlet o on o.id = t.outlet_id group by 1, 2) x), '[]'),
    'shift_terbuka', (select count(*) from sesi_kas s where s.ditutup_at is null and s.mode = p_mode
                        and (p_outlet is null or s.outlet_id = p_outlet)
                        and (p_outlet is not null or exists(select 1 from outlet od where od.id=s.outlet_id and od.tampil_dashboard_pos)))
  );
$function$

