-- Read-only source baseline for a future MySQL copy. Execute against Supabase
-- with a read-only role. Never run it as part of a production checkout.
-- Values are text to avoid rounding BIGINT money in JavaScript JSON parsers.
-- Operational dates follow Matoer's 03:00 WIB boundary via public.tgl_op().
WITH transaksi_bulan AS (
  SELECT
    t.outlet_id,
    date_trunc('month', public.tgl_op(t.created_at)::timestamp)::date AS bulan,
    t.mode::text AS mode,
    t.status,
    count(*) AS jumlah_struk,
    count(DISTINCT t.client_id) FILTER (WHERE t.client_id IS NOT NULL) AS client_id_unik,
    coalesce(sum(t.subtotal), 0)::text AS subtotal_rp,
    coalesce(sum(t.diskon), 0)::text AS diskon_rp,
    coalesce(sum(t.total), 0)::text AS total_rp,
    coalesce(sum(t.hpp_teoritis), 0)::text AS hpp_teoritis_rp
  FROM public.transaksi AS t
  GROUP BY t.outlet_id, date_trunc('month', public.tgl_op(t.created_at)::timestamp)::date,
    t.mode, t.status
),
item_bulan AS (
  SELECT
    t.outlet_id,
    date_trunc('month', public.tgl_op(t.created_at)::timestamp)::date AS bulan,
    t.mode::text AS mode,
    t.status,
    count(i.id) AS jumlah_baris_item,
    coalesce(sum(i.qty), 0) AS jumlah_cup
  FROM public.transaksi AS t
  LEFT JOIN public.item_transaksi AS i ON i.transaksi_id = t.id
  GROUP BY t.outlet_id, date_trunc('month', public.tgl_op(t.created_at)::timestamp)::date,
    t.mode, t.status
)
SELECT
  concat_ws('|', x.outlet_id::text, x.bulan::text, x.mode, x.status) AS id,
  x.outlet_id::text,
  x.bulan::text,
  x.mode,
  x.status,
  x.jumlah_struk::text,
  x.client_id_unik::text,
  i.jumlah_baris_item::text,
  i.jumlah_cup::text,
  x.subtotal_rp,
  x.diskon_rp,
  x.total_rp,
  x.hpp_teoritis_rp
FROM transaksi_bulan AS x
JOIN item_bulan AS i USING (outlet_id, bulan, mode, status)
ORDER BY x.outlet_id, x.bulan, x.mode, x.status;
