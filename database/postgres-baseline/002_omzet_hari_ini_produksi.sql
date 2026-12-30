-- Definisi PRODUKSI omzet_hari_ini (diambil read-only 30 Des 2026) untuk sandbox pembanding. Jangan dijalankan ke produksi.
CREATE OR REPLACE FUNCTION public.omzet_hari_ini(p_outlet uuid DEFAULT NULL::uuid, p_mode mode_data DEFAULT 'asli'::mode_data)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  with w as (
    select public.tgl_op(now()) hari,
           public.awal_op(public.tgl_op(now())) awal
  ), t as (
    select tr.outlet_id, tr.total, tr.created_at,
           tr.created_at >= w.awal kini
    from transaksi tr, w
    where tr.status = 'lunas' and tr.mode = p_mode
      and (p_outlet is null or tr.outlet_id = p_outlet)
      and (p_outlet is not null or exists(select 1 from outlet od where od.id=tr.outlet_id and od.tampil_dashboard_pos))
      and tr.created_at >= w.awal - interval '1 day'
      and tr.created_at <= now()
      and (tr.created_at >= w.awal or tr.created_at <= now() - interval '1 day')
  )
  select jsonb_build_object(
    'hari', (select hari from w),
    'sekarang', now(),
    'omzet', coalesce((select sum(total) from t where kini), 0),
    'trx', (select count(*) from t where kini),
    'terakhir', (select max(created_at) from t where kini),
    'kemarin_omzet', coalesce((select sum(total) from t where not kini), 0),
    'kemarin_trx', (select count(*) from t where not kini),
    'outlet', coalesce((select jsonb_agg(x order by x.omzet desc) from (
        select t.outlet_id, o.nama, sum(t.total) omzet, count(*) trx
        from t join outlet o on o.id = t.outlet_id where t.kini group by 1, 2) x), '[]'),
    'jam', coalesce((select jsonb_agg(x order by (x.jam + 24 - extract(hour from public.jam_tutup_buku())::int) % 24) from (
        select extract(hour from created_at at time zone 'Asia/Jakarta')::int jam, count(*) trx
        from t where kini group by 1) x), '[]')
  );
$function$;
