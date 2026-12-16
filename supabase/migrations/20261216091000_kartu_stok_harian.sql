-- Kartu stok bahan baku per tanggal (bahan × tanggal) untuk satu outlet: hanya baca.
-- Saldo direkonstruksi dari stok sekarang dikurangi mutasi sesudah periode (sama dengan laporan_stok_outlet).
create or replace function public.kartu_stok_harian(p_outlet uuid, p_awal date, p_akhir date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare mulai timestamptz; selesai timestamptz; hasil jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.pengguna where id = auth.uid() and status = 'aktif') then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is null or not stok_outlet_internal.lihat(p_outlet) then raise exception 'Tidak diizinkan'; end if;
  if p_awal is null or p_akhir is null or p_akhir < p_awal or p_akhir - p_awal > 92 or p_akhir > public.tgl_op(now()) then
    raise exception 'Pilih periode maksimal 93 hari sampai hari operasional ini'; end if;
  mulai := public.awal_op(p_awal); selesai := public.awal_op(p_akhir + 1);
  with rentang as (
    select bahan_id, public.tgl_op(created_at) tanggal, jenis, jumlah from public.mutasi_stok
     where mode = 'asli' and outlet_id = p_outlet and created_at >= mulai and created_at < selesai
  ),
  sesudah as (
    select bahan_id, sum(jumlah) n from public.mutasi_stok where mode = 'asli' and outlet_id = p_outlet and created_at >= selesai group by 1
  ),
  kunci as (
    select bahan_id from public.stok where mode = 'asli' and outlet_id = p_outlet
    union select bahan_id from rentang
  ),
  hari as (
    select bahan_id, tanggal,
      coalesce(sum(jumlah) filter (where jumlah > 0 and jenis not in ('void','opname','koreksi','pemakaian','waste','marketing')), 0) masuk,
      coalesce(-sum(jumlah) filter (where jenis = 'pemakaian'), 0) pakai,
      coalesce(sum(jumlah) filter (where jenis = 'void'), 0) kembali,
      coalesce(-sum(jumlah) filter (where jenis = 'waste'), 0) waste,
      coalesce(-sum(jumlah) filter (where jenis = 'marketing'), 0) marketing,
      coalesce(sum(jumlah) filter (where jenis = 'opname'), 0) so,
      coalesce(sum(jumlah) filter (where jenis = 'koreksi'), 0) koreksi,
      coalesce(-sum(jumlah) filter (where jumlah < 0 and jenis not in ('pemakaian','waste','marketing','opname','koreksi','void')), 0) keluar_lain
    from rentang group by 1, 2
  )
  select jsonb_build_object(
    'bahan', coalesce((select jsonb_agg(jsonb_build_object('bahan_id', k.bahan_id, 'nama', b.nama, 'satuan', b.satuan_pakai, 'kategori', b.kategori,
        'akhir', coalesce(s.jumlah, 0) - coalesce(z.n, 0), 'minimum', coalesce(c.minimum, b.stok_min), 'aktif', coalesce(c.aktif, true))
        order by b.kategori nulls last, b.urutan nulls last, b.nama)
      from kunci k join public.bahan b on b.id = k.bahan_id
      left join public.stok s on s.mode = 'asli' and s.outlet_id = p_outlet and s.bahan_id = k.bahan_id
      left join sesudah z on z.bahan_id = k.bahan_id
      left join public.setelan_stok_outlet c on c.outlet_id = p_outlet and c.bahan_id = k.bahan_id), '[]'::jsonb),
    'hari', coalesce((select jsonb_agg(to_jsonb(h) order by h.tanggal) from hari h), '[]'::jsonb)
  ) into hasil;
  return hasil;
end $$;

revoke all on function public.kartu_stok_harian(uuid, date, date) from public, anon;
grant execute on function public.kartu_stok_harian(uuid, date, date) to authenticated;
