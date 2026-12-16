-- Pergerakan titipan per tanggal (barang × tanggal): hanya baca, sumber sama dengan rekap_titipan_barang.
create or replace function public.pergerakan_titipan_harian(p_outlet uuid, p_awal date, p_akhir date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare hasil jsonb;
begin
  if auth.uid() is null or not boleh_outlet(p_outlet) then raise exception 'Tidak diizinkan'; end if;
  if p_awal is null or p_akhir is null or p_akhir < p_awal or p_akhir - p_awal > 92 then raise exception 'Rentang tanggal tidak valid (maks. 93 hari)'; end if;
  with jual as (
    select it.barang_id, public.tgl_op(t.created_at) tanggal, i.qty * it.qty jumlah
      from item_transaksi i join transaksi t on t.id = i.transaksi_id join isi_titipan it on it.menu_id = i.menu_id
     where t.outlet_id = p_outlet and t.mode = 'asli' and t.status = 'lunas' and t.created_at < public.awal_op(p_akhir + 1)
    union all
    select it.barang_id, pk.tanggal, (x->>'qty')::numeric * it.qty
      from produk_keluar pk cross join jsonb_array_elements(pk.items) x join isi_titipan it on it.menu_id::text = x->>'menu_id'
     where pk.outlet_id = p_outlet and pk.mode = 'asli' and pk.deleted_at is null and pk.tanggal <= p_akhir
  ),
  ms as (
    select barang_id, tanggal, coalesce(jenis, 'masuk') jenis, qty from titipan_masuk
     where outlet_id = p_outlet and barang_id is not null and tanggal <= p_akhir
  ),
  awal as (
    select barang_id, sum(n) n from (
      select barang_id, qty n from ms where tanggal < p_awal
      union all select barang_id, -jumlah from jual where tanggal < p_awal) z group by 1
  ),
  hari as (
    select barang_id, tanggal,
           sum(case when k = 'masuk' then n else 0 end) masuk,
           sum(case when k = 'retur' then -n else 0 end) retur,
           sum(case when k = 'rusak' then -n else 0 end) rusak,
           sum(case when k = 'koreksi' then n else 0 end) koreksi,
           sum(case when k = 'jual' then n else 0 end) terjual,
           count(*) filter (where k <> 'jual') catatan
      from (
        select barang_id, tanggal, case when jenis in ('masuk', 'retur', 'rusak') then jenis else 'koreksi' end k, qty n from ms where tanggal >= p_awal
        union all select barang_id, tanggal, 'jual', jumlah from jual where tanggal >= p_awal
      ) z group by 1, 2
  )
  select jsonb_build_object(
    'awal', coalesce((select jsonb_object_agg(barang_id, n) from awal), '{}'::jsonb),
    'hari', coalesce((select jsonb_agg(jsonb_build_object('barang_id', barang_id, 'tanggal', tanggal, 'masuk', masuk, 'retur', retur,
                       'rusak', rusak, 'koreksi', koreksi, 'terjual', terjual, 'catatan', catatan) order by tanggal) from hari), '[]'::jsonb)
  ) into hasil;
  return hasil;
end $$;

revoke all on function public.pergerakan_titipan_harian(uuid, date, date) from public, anon;
grant execute on function public.pergerakan_titipan_harian(uuid, date, date) to authenticated;
