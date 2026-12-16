-- Pemeriksaan kelengkapan resep (hanya baca): menu terjual yang tidak mengurangi bahan sama sekali,
-- menu titipan yang belum dihubungkan ke barang titipan, bahan aktif yang tidak dipakai resep apa pun,
-- dan takaran yang sangat kecil (kemungkinan salah ketik).
create or replace function public.cek_resep_menu(p_outlet uuid default null, p_hari int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare mulai timestamptz; hasil jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.pengguna where id = auth.uid() and status = 'aktif') then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is not null and not stok_outlet_internal.lihat(p_outlet) then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is null and not (stok_outlet_internal.pusat() or public.punya_peran('{finance,hrd,manajer_area}')) then raise exception 'Pilih outlet yang diizinkan'; end if;
  mulai := now() - make_interval(days => least(greatest(coalesce(p_hari, 30), 1), 366));
  with lokasi as (
    select id from public.outlet where mode = 'asli' and deleted_at is null and (p_outlet is null or id = p_outlet) and stok_outlet_internal.lihat(id)
  ),
  jual as (
    select i.menu_id, sum(i.qty) qty, max(t.created_at) terakhir
      from public.item_transaksi i join public.transaksi t on t.id = i.transaksi_id
     where t.mode = 'asli' and t.status = 'lunas' and t.created_at >= mulai
       and t.outlet_id in (select id from lokasi)
     group by 1
  ),
  m as (
    select j.menu_id, j.qty, j.terakhir, mn.nama, mn.titipan, ind.nama induk,
           exists (select 1 from public.resep r where r.menu_id = j.menu_id and r.deleted_at is null) ada_resep,
           exists (select 1 from public.isi_titipan it where it.menu_id = j.menu_id) ada_isi
      from jual j join public.menu mn on mn.id = j.menu_id left join public.menu ind on ind.id = mn.induk_id
  )
  select jsonb_build_object(
    'tanpa_resep', coalesce((select jsonb_agg(jsonb_build_object('menu_id', menu_id, 'nama', nama, 'induk', induk, 'terjual', qty, 'terakhir', terakhir) order by qty desc)
                     from m where not titipan and not ada_resep and not ada_isi), '[]'::jsonb),
    'titipan_tanpa_barang', coalesce((select jsonb_agg(jsonb_build_object('menu_id', menu_id, 'nama', nama, 'induk', induk, 'terjual', qty, 'terakhir', terakhir) order by qty desc)
                     from m where titipan and not ada_isi), '[]'::jsonb),
    'bahan_tak_terpakai', coalesce((select jsonb_agg(jsonb_build_object('bahan_id', b.id, 'nama', b.nama, 'satuan', b.satuan_pakai, 'kategori', b.kategori) order by b.kategori, b.nama)
                     from public.bahan b where b.mode = 'asli' and b.deleted_at is null
                      and not exists (select 1 from public.resep r join public.menu mn on mn.id = r.menu_id and mn.deleted_at is null where r.bahan_id = b.id and r.deleted_at is null)), '[]'::jsonb),
    'takaran_janggal', coalesce((select jsonb_agg(jsonb_build_object('menu_id', mn.id, 'menu', mn.nama, 'bahan', b.nama, 'takaran', r.takaran, 'satuan', b.satuan_pakai) order by mn.nama)
                     from public.resep r join public.bahan b on b.id = r.bahan_id join public.menu mn on mn.id = r.menu_id
                    where r.deleted_at is null and mn.deleted_at is null and mn.mode = 'asli'
                      and lower(b.satuan_pakai) in ('g', 'gr', 'gram', 'ml') and r.takaran > 0 and r.takaran < 0.5), '[]'::jsonb),
    'bahan_terhapus', coalesce((select jsonb_agg(jsonb_build_object('menu_id', mn.id, 'menu', mn.nama, 'bahan', b.nama, 'takaran', r.takaran, 'satuan', b.satuan_pakai,
                       'pengganti', (select b2.nama from public.bahan b2 where b2.mode = 'asli' and b2.deleted_at is null and lower(b2.nama) = lower(b.nama) limit 1)) order by mn.nama)
                     from public.resep r join public.bahan b on b.id = r.bahan_id join public.menu mn on mn.id = r.menu_id
                    where r.deleted_at is null and mn.deleted_at is null and mn.mode = 'asli' and b.deleted_at is not null), '[]'::jsonb),
    'hari', least(greatest(coalesce(p_hari, 30), 1), 366)
  ) into hasil;
  return hasil;
end $$;

revoke all on function public.cek_resep_menu(uuid, int) from public, anon;
grant execute on function public.cek_resep_menu(uuid, int) to authenticated;
