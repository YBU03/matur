CREATE OR REPLACE FUNCTION public.pantau_pos_periode(p_outlet uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t date := public.tgl_op(now());
  awal_bln date := date_trunc('month', t)::date;
  per jsonb := '[]';
  r record;
begin
  if not exists (select 1 from matur_internal.outlet_pantau()) then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is not null and p_outlet not in (select matur_internal.outlet_pantau()) then raise exception 'Outlet tidak diizinkan'; end if;
  for r in
    select * from (values
      ('hari',   'Hari ini',        t,                                   t,                     t - 1,                                 t - 1),
      ('kemarin','Kemarin',         t - 1,                               t - 1,                 t - 2,                                 t - 2),
      ('3',      '3 hari terakhir', t - 2,                               t,                     t - 5,                                 t - 3),
      ('7',      '7 hari terakhir', t - 6,                               t,                     t - 13,                                t - 7),
      ('bulan_lalu','Bulan lalu',   (awal_bln - interval '1 month')::date, awal_bln - 1,        (awal_bln - interval '2 month')::date, (awal_bln - interval '1 month')::date - 1),
      ('90',     '3 bulan terakhir',t - 89,                              t,                     t - 179,                               t - 90)
    ) v(kode, label, dari, sampai, p_dari, p_sampai)
  loop
    per := per || jsonb_build_object('kode', r.kode, 'label', r.label, 'dari', r.dari, 'sampai', r.sampai,
      'omzet', s.omzet, 'trx', s.trx, 'prev_omzet', s.prev_omzet, 'prev_trx', s.prev_trx)
    from (
      select coalesce(sum(x.total) filter (where d between r.dari and r.sampai), 0) omzet,
             count(*) filter (where d between r.dari and r.sampai) trx,
             coalesce(sum(x.total) filter (where d between r.p_dari and r.p_sampai), 0) prev_omzet,
             count(*) filter (where d between r.p_dari and r.p_sampai) prev_trx
      from (select tr.total, public.tgl_op(tr.created_at) d
            from transaksi tr
            where tr.status = 'lunas' and tr.mode = 'asli'
              and tr.outlet_id in (select matur_internal.outlet_pantau())
              and (p_outlet is null or tr.outlet_id = p_outlet)
      and exists(select 1 from outlet od where od.id=tr.outlet_id and od.tampil_dashboard_pos)
              and tr.created_at >= public.awal_op(least(r.dari, r.p_dari))
              and tr.created_at <  public.awal_op(r.sampai + 1)) x
    ) s;
  end loop;
  return jsonb_build_object(
    'hari_ini', t,
    'outlet', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'nama', o.nama, 'jam_operasional', o.jam_operasional) order by o.nama), '[]')
               from outlet o where o.tampil_dashboard_pos and o.id in (select matur_internal.outlet_pantau())),
    'periode', per);
end $function$

