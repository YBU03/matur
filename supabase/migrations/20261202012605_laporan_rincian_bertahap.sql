-- Heavy detail reports: authorize and page source rows BEFORE assembling JSON.
create function public.laporan_rincian_halaman(p_jenis text,p_outlet uuid,p_dari date,p_sampai date,
 p_mode public.mode_data default 'asli',p_bahan uuid default null,p_offset integer default 0,p_limit integer default 100,p_sidik text default null)
returns jsonb language plpgsql stable security definer set search_path='public' as $$
declare ta timestamptz:=public.awal_op(p_dari); tb timestamptz:=public.awal_op(p_sampai+1);
 r jsonb; sidik text; n bigint;
begin
  if p_sampai < p_dari then raise exception 'Tanggal akhir sebelum tanggal awal'; end if;
  if p_sampai - p_dari > 400 then raise exception 'Rentang maksimal 400 hari'; end if;
  if p_outlet is null then
    if not punya_peran('{owner,admin_pusat,finance,admin_gudang,hrd}') then raise exception 'Tidak diizinkan'; end if;
  elsif not (punya_peran('{owner,admin_pusat,finance,admin_gudang,manajer_area,hrd}') and boleh_outlet(p_outlet) or peran_di_outlet(p_outlet, '{spv}')) then
    raise exception 'Tidak diizinkan';
  end if;


 if p_jenis is null or p_jenis not in ('transaksi','mutasi_barang') then raise exception 'Jenis rincian tidak didukung'; end if;
 if p_jenis='transaksi' and p_outlet is null then raise exception 'Pilih outlet untuk laporan penjualan'; end if;
 if p_limit is null or p_limit<1 or p_limit>500 or p_offset is null or p_offset<0 then raise exception 'Halaman tidak valid'; end if;
 select md5(coalesce(string_agg(outlet_id::text||':'||(case when p_outlet is null then gudang_revisi else revisi end)::text,',' order by outlet_id),'')) into sidik
 from public.sinyal_dashboard where p_outlet is null or outlet_id=p_outlet;
 if p_sidik is not null and p_sidik<>sidik then raise exception 'Data berubah. Muat ulang laporan sebelum melanjutkan agar rincian tetap konsisten.'; end if;
 if p_jenis='transaksi' then
 select count(*) into n from public.transaksi where outlet_id=p_outlet and mode=p_mode and created_at>=ta and created_at<tb;
    select coalesce(jsonb_agg(x order by sort_waktu desc, sort_id desc), '[]') into r from (
      select jsonb_build_object('id', t.id, 'waktu', t.created_at, 'nomor', t.nomor,
        'kategori', (select string_agg(distinct km.nama, ', ') from item_transaksi i2 join menu m2 on m2.id = i2.menu_id join kategori_menu km on km.id = m2.kategori_id where i2.transaksi_id = t.id),
        'dihapus_alasan', t.dihapus_alasan, 'dihapus_at', t.dihapus_at, 'kanal', case when t.sumber_penjualan is null then t.kanal::text end, 'tipe', case when t.sumber_penjualan is null then t.tipe end, 'kasir', s.nama_kasir,
        'pelanggan', t.pelanggan, 'item', coalesce(t.sumber_penjualan->>'products', (select string_agg(i.qty || 'x ' || i.nama, ', ') from item_transaksi i where i.transaksi_id = t.id)),
        'outlet', (select nama from outlet where id=t.outlet_id),
        'ref', coalesce(t.sumber_penjualan->>'ref', 'POS-'||to_char(t.created_at at time zone 'Asia/Jakarta','DDMMYY')||'-'||t.nomor),
        'nomor_sumber', t.sumber_penjualan->>'no',
        'qty', coalesce((t.sumber_penjualan->>'qty')::int, (select coalesce(sum(i.qty),0) from item_transaksi i where i.transaksi_id=t.id)),
        'pajak', coalesce((t.sumber_penjualan->>'pajak')::bigint,0), 'service_charge', coalesce((t.sumber_penjualan->>'service_charge')::bigint,0),
        'penyesuaian', coalesce((t.sumber_penjualan->>'penyesuaian')::bigint,0),
        'dibayar', (select coalesce(sum(p.nominal),0) from pembayaran p where p.transaksi_id=t.id),
        'terakhir_dibayar', case when t.status='lunas' then case when t.sumber_penjualan is not null then to_char(t.created_at at time zone 'Asia/Jakarta','YYYY-MM-DD') else t.created_at::text end end,
        'sisa', greatest(t.total-(select coalesce(sum(p.nominal),0) from pembayaran p where p.transaksi_id=t.id),0),
        'sumber', t.sumber_penjualan->>'file',
        'metode_sumber', t.sumber_penjualan->>'method',
        'subtotal', t.subtotal, 'diskon', t.diskon, 'total', t.total,
        'metode', (select string_agg(distinct p.metode::text, ' + ') from pembayaran p where p.transaksi_id = t.id),
        'status', t.status, 'alasan', t.void_alasan, 'void_oleh', coalesce(t.void_nama, (select nama from pengguna where id = t.void_oleh)), 'kategori', t.void_kategori, 'void_at', t.void_at) x, t.created_at sort_waktu, t.id sort_id
      from (select * from public.transaksi where outlet_id=p_outlet and mode=p_mode and created_at>=ta and created_at<tb
 order by created_at desc,id desc limit p_limit offset p_offset) t left join sesi_kas s on s.id = t.sesi_kas_id
      where t.outlet_id = p_outlet and t.mode = p_mode and t.created_at >= ta and t.created_at < tb
        and (p_jenis = 'transaksi' or t.status = 'void')) s;


 else
 select count(*) into n from public.mutasi_stok m join public.bahan b on b.id=m.bahan_id
 where m.mode=p_mode and m.outlet_id is not distinct from p_outlet and m.created_at>=ta and m.created_at<tb and (p_bahan is null or m.bahan_id=p_bahan);
    select coalesce(jsonb_agg(x order by sort_waktu desc, sort_id desc), '[]') into r from (
      select jsonb_build_object('waktu', m.created_at, 'bahan', b.nama, 'satuan', b.satuan_pakai, 'jenis', m.jenis,
        'masuk', greatest(m.jumlah, 0), 'keluar', greatest(-m.jumlah, 0), 'keterangan', m.keterangan, 'oleh', u.nama) x, m.created_at sort_waktu, m.id sort_id
      from (select * from public.mutasi_stok where mode=p_mode and outlet_id is not distinct from p_outlet
 and created_at>=ta and created_at<tb and (p_bahan is null or bahan_id=p_bahan)
 order by created_at desc,id desc limit p_limit offset p_offset) m join bahan b on b.id = m.bahan_id left join pengguna u on u.id = m.dibuat_oleh
      where m.mode = p_mode and m.outlet_id is not distinct from p_outlet and m.created_at >= ta and m.created_at < tb
        and (p_bahan is null or m.bahan_id = p_bahan)
      order by m.created_at desc,m.id desc) s;


 end if;
 return jsonb_build_object('rows',r,'total',n,'sidik',sidik);
end $$;
revoke all on function public.laporan_rincian_halaman(text,uuid,date,date,public.mode_data,uuid,integer,integer,text) from public,anon;
grant execute on function public.laporan_rincian_halaman(text,uuid,date,date,public.mode_data,uuid,integer,integer,text) to authenticated;
