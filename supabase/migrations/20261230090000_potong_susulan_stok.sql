-- Potong susulan: penjualan lunas yang belum memotong stok bahan karena resep menunya baru diisi.
-- Memakai resep saat ini, jenis 'pemakaian' + ref_id = id transaksi (void/hapus otomatis mengembalikan),
-- idempoten (transaksi yang sudah punya mutasi apa pun dilewati), jam transaksi asli tidak diubah.
create schema if not exists stok_susulan;
revoke all on schema stok_susulan from public;

create or replace function stok_susulan.kandidat(p_outlet uuid, p_dari date, p_sampai date)
returns table(transaksi_id uuid, nomor text, waktu timestamptz, bahan_id uuid, jumlah numeric)
language sql stable security definer set search_path = '' as $$
  select t.id, t.nomor::text, t.created_at, ri.bahan_id,
         sum(ri.takaran * x.qty * case when ri.varian_id is null then 1 else matur_internal.jumlah_varian(ri.varian_id, x.varian_ids) end)
  from public.transaksi t
  join public.item_transaksi x on x.transaksi_id = t.id
  join public.resep ri on ri.menu_id = x.menu_id and ri.deleted_at is null
   and (ri.varian_id is null or ri.varian_id = any(x.varian_ids))
  where t.outlet_id = p_outlet and t.mode = 'asli' and t.status = 'lunas'
    and (t.created_at at time zone 'Asia/Jakarta')::date between p_dari and p_sampai
    and not exists (select 1 from public.mutasi_stok m where m.ref_id = t.id)
  group by t.id, t.nomor, t.created_at, ri.bahan_id
$$;

create or replace function public.stok_belum_terpotong(p_outlet uuid, p_dari date default null, p_sampai date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d date := coalesce(p_dari, ((now() at time zone 'Asia/Jakarta')::date - 60)); s date := coalesce(p_sampai, (now() at time zone 'Asia/Jakarta')::date);
begin
  if auth.uid() is null or not public.boleh_outlet(p_outlet) then raise exception 'Tidak berhak'; end if;
  return jsonb_build_object(
    'dari', d, 'sampai', s,
    'transaksi', (select count(distinct transaksi_id) from stok_susulan.kandidat(p_outlet, d, s)),
    'bahan', coalesce((select jsonb_agg(jsonb_build_object('bahan_id', b.id, 'nama', b.nama, 'urutan', b.urutan, 'satuan', b.satuan_pakai,
        'jumlah', round(k.jml, 2), 'nilai', round(k.jml * coalesce(b.harga_pokok, 0))) order by b.urutan nulls last, b.nama)
      from (select bahan_id, sum(jumlah) jml from stok_susulan.kandidat(p_outlet, d, s) group by 1) k join public.bahan b on b.id = k.bahan_id), '[]'),
    'menu', coalesce((select jsonb_agg(jsonb_build_object('nama', m.nama, 'qty', m.qty, 'transaksi', m.n, 'terakhir', m.terakhir) order by m.qty desc)
      from (select x.nama, sum(x.qty) qty, count(distinct x.transaksi_id) n, max(t.created_at) terakhir
            from public.item_transaksi x join public.transaksi t on t.id = x.transaksi_id
            where x.transaksi_id in (select distinct transaksi_id from stok_susulan.kandidat(p_outlet, d, s))
              and exists (select 1 from public.resep r where r.menu_id = x.menu_id and r.deleted_at is null)
            group by x.nama) m), '[]'));
end $$;

create or replace function public.potong_susulan_stok(p_outlet uuid, p_dari date, p_sampai date, p_kunci text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; n_tx int := 0; n_baris int := 0; total numeric := 0;
begin
  if auth.uid() is null or not public.punya_peran('{owner,admin_pusat,finance}') or not public.boleh_outlet(p_outlet) then
    raise exception 'Hanya Owner/Admin Pusat/Finance';
  end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari then raise exception 'Rentang tanggal tidak valid'; end if;
  perform pg_advisory_xact_lock(hashtext('susulan:' || p_outlet::text));
  select count(distinct transaksi_id) into n_tx from stok_susulan.kandidat(p_outlet, p_dari, p_sampai);
  for r in select k.*, b.harga_pokok from stok_susulan.kandidat(p_outlet, p_dari, p_sampai) k join public.bahan b on b.id = k.bahan_id loop
    perform public.geser_stok('asli', p_outlet, r.bahan_id, -r.jumlah, 'pemakaian', r.transaksi_id,
      'Susulan POS #' || r.nomor || ' (' || to_char(r.waktu at time zone 'Asia/Jakarta', 'DD/MM HH24:MI') || ', resep baru diisi)');
    n_baris := n_baris + 1;
    total := total + r.jumlah * coalesce(r.harga_pokok, 0);
  end loop;
  insert into public.log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_baru)
  values (auth.uid(), 'potong_susulan_stok', 'outlet', p_outlet::text,
          jsonb_build_object('dari', p_dari, 'sampai', p_sampai, 'transaksi', n_tx, 'baris', n_baris, 'nilai_hpp', round(total), 'kunci', p_kunci));
  return jsonb_build_object('ok', format('%s transaksi dipotong susulan (%s baris bahan, HPP Rp %s).', n_tx, n_baris, to_char(round(total), 'FM999G999G999')),
    'transaksi', n_tx, 'baris', n_baris, 'nilai', round(total));
end $$;

revoke all on function stok_susulan.kandidat(uuid, date, date) from public, anon, authenticated;
revoke all on function public.stok_belum_terpotong(uuid, date, date) from public, anon;
revoke all on function public.potong_susulan_stok(uuid, date, date, text) from public, anon;
grant execute on function public.stok_belum_terpotong(uuid, date, date) to authenticated;
grant execute on function public.potong_susulan_stok(uuid, date, date, text) to authenticated;

-- Peringatan di editor resep: menu ini sudah terjual (60 hari) pada transaksi yang belum memotong stok.
create or replace function public.menu_belum_terpotong(p_menu uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or not public.punya_peran('{owner,admin_pusat,finance,hrd,admin_gudang,spv,manajer_area}') then null else
  jsonb_build_object('transaksi', count(distinct t.id), 'qty', coalesce(sum(x.qty), 0)) end
  from public.item_transaksi x join public.transaksi t on t.id = x.transaksi_id
  where x.menu_id = p_menu and t.mode = 'asli' and t.status = 'lunas' and t.created_at > now() - interval '60 days'
    and public.boleh_outlet(t.outlet_id)
    and not exists (select 1 from public.mutasi_stok m where m.ref_id = t.id)
$$;
revoke all on function public.menu_belum_terpotong(uuid) from public, anon;
grant execute on function public.menu_belum_terpotong(uuid) to authenticated;
