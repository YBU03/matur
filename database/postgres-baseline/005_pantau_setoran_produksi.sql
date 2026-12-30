-- Definisi produksi (dibaca read-only 30 Des 2026) untuk pantau_pos & rekap_setoran: memakai hari operasional (awal_op/tgl_op).
-- Hanya dipasang di PostgreSQL sandbox lokal sebagai acuan uji pembanding; TIDAK dijalankan ke produksi.
create or replace function public.pantau_pos(p_outlet uuid, p_dari date, p_sampai date) returns jsonb
language plpgsql security definer set search_path = public as $f$
declare hasil jsonb;
begin
  if not exists (select 1 from matur_internal.outlet_pantau()) then raise exception 'Tidak diizinkan'; end if;
  if p_outlet is not null and p_outlet not in (select matur_internal.outlet_pantau()) then raise exception 'Outlet tidak diizinkan'; end if;
  if p_sampai < p_dari or p_sampai - p_dari > 400 then raise exception 'Rentang tanggal tidak valid (maks. 400 hari)'; end if;
  with semua as (
    select tr.*, (tr.created_at at time zone 'Asia/Jakarta') lokal
    from transaksi tr
    where tr.mode = 'asli'
      and tr.outlet_id in (select matur_internal.outlet_pantau())
      and (p_outlet is null or tr.outlet_id = p_outlet)
      and exists(select 1 from outlet od where od.id=tr.outlet_id and od.tampil_dashboard_pos)
      and tr.created_at >= public.awal_op(p_dari)
      and tr.created_at <  public.awal_op(p_sampai + 1)
  ), t as (select * from semua where status = 'lunas')
  select jsonb_build_object(
    'kpi', (select jsonb_build_object('omzet', coalesce(sum(total), 0), 'trx', count(*), 'impor_tanpa_rincian', count(*) filter(where sumber_penjualan is not null), 'diskon', coalesce(sum(diskon), 0),
                                      'void', (select count(*) from semua where status = 'void')) from t),
    'harian', coalesce((select jsonb_agg(x order by x.tgl) from (
        select (lokal - public.jam_tutup_buku())::date tgl, outlet_id, sum(total) omzet, count(*) trx from t group by 1, 2) x), '[]'),
    'kanal', coalesce((select jsonb_agg(x order by x.omzet desc) from (
        select kanal, sum(total) omzet, count(*) trx from t group by 1) x), '[]'),
    'jam', coalesce((select jsonb_agg(x) from (
        select extract(isodow from lokal - public.jam_tutup_buku())::int dow, extract(hour from lokal)::int jam, count(*) trx, sum(total) omzet from t group by 1, 2) x), '[]'),
    'menu', coalesce((select jsonb_agg(x order by x.qty desc, x.omzet desc) from (
        select m.nama, sum(i.qty) qty, sum(i.qty * i.harga) omzet
        from t join item_transaksi i on i.transaksi_id = t.id join menu m on m.id = i.menu_id
        group by m.id, m.nama) x), '[]'),
    'outlet', coalesce((select jsonb_agg(x order by x.omzet desc) from (
        select t.outlet_id, o.nama, sum(t.total) omzet, count(*) trx
        from t join outlet o on o.id = t.outlet_id group by 1, 2) x), '[]')
  ) into hasil;
  return hasil;
end $f$;

create or replace function public.rekap_setoran(p_outlet uuid, p_dari date, p_sampai date) returns jsonb
language plpgsql security definer set search_path = public as $f$
declare hasil jsonb;
begin
 if not operasional_boleh(p_outlet,'setoran') then raise exception 'Tidak diizinkan'; end if;
 if p_dari is null or p_sampai is null or p_sampai<p_dari or p_sampai-p_dari>92 then raise exception 'Rentang maksimal 93 hari'; end if;
 with hari as(select generate_series(p_dari,p_sampai,'1 day')::date tanggal),
 pos as(select public.tgl_op(t.created_at) tanggal,
   sum(p.nominal) filter(where p.metode='tunai') tunai,sum(p.nominal) filter(where p.metode='qris') qris,
   sum(p.nominal) filter(where p.metode not in ('tunai','qris')) non_tunai
   from pembayaran p join transaksi t on t.id=p.transaksi_id where t.outlet_id=p_outlet and t.mode='asli' and t.status='lunas'
   and t.created_at>=public.awal_op(p_dari) and t.created_at<public.awal_op(p_sampai+1) group by 1),
 biaya as(select x.tanggal,sum(x.jumlah) filter(where x.sumber='laci') laci,sum(x.jumlah) filter(where x.sumber='pusat') pusat from (
   select case when b.sumber='laci' and b.sesi_kas_id is not null then greatest(b.tanggal, public.tgl_op(b.created_at)) else b.tanggal end tanggal,b.jumlah,b.sumber
     from biaya_outlet b left join sesi_kas sk on sk.id=b.sesi_kas_id
    where b.outlet_id=p_outlet and b.mode='asli' and b.deleted_at is null and b.tanggal between p_dari-7 and p_sampai+7) x
   where x.tanggal between p_dari and p_sampai group by 1),
 setor as(select a.tanggal,sum(a.jumlah) filter(where s.status='disetujui') disetujui,sum(a.jumlah) filter(where s.status='menunggu') menunggu
   from alokasi_setoran a join setoran_omzet s on s.id=a.setoran_id where s.outlet_id=p_outlet and a.tanggal between p_dari and p_sampai group by 1)
 select coalesce(jsonb_agg(jsonb_build_object('tanggal',h.tanggal,'tunai',coalesce(p.tunai,0),'qris',coalesce(p.qris,0),'non_tunai',coalesce(p.non_tunai,0),
 'pengeluaran_laci',coalesce(b.laci,0),'pengeluaran_pusat',coalesce(b.pusat,0),'modal_ditahan',coalesce(r.modal_ditahan,0),'koreksi',coalesce(r.koreksi,0),'alasan',r.alasan,
 'seharusnya',coalesce(p.tunai,0)-coalesce(b.laci,0)-coalesce(r.modal_ditahan,0)+coalesce(r.koreksi,0),
 'disetujui',coalesce(s.disetujui,0),'menunggu',coalesce(s.menunggu,0),
 'sisa',coalesce(p.tunai,0)-coalesce(b.laci,0)-coalesce(r.modal_ditahan,0)+coalesce(r.koreksi,0)-coalesce(s.disetujui,0)-coalesce(s.menunggu,0)) order by h.tanggal),'[]') into hasil
 from hari h left join pos p using(tanggal) left join biaya b using(tanggal) left join setor s using(tanggal)
 left join rekonsiliasi_kas_harian r on r.outlet_id=p_outlet and r.tanggal=h.tanggal;
 return hasil;
end $f$;
