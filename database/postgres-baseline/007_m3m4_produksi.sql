-- Definisi PRODUKSI (dibaca 31 Des 2026, SELECT saja) untuk fungsi M3/M4 yang belum ada di salinan sandbox.
-- HANYA untuk PostgreSQL sandbox pembanding; jangan dijalankan ke produksi.
CREATE OR REPLACE FUNCTION public.catat_produk_keluar(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_outlet uuid := (p->>'outlet_id')::uuid; v_id uuid := gen_random_uuid(); it jsonb; m menu; v_qty int; v_hpp bigint; v_items jsonb := '[]'; v_th bigint := 0; v_tj bigint := 0; r record;
begin
  if not (peran_di_outlet(v_outlet, '{kasir,barista,spv}') or punya_peran('{owner,admin_pusat,finance}')) then raise exception 'Tidak diizinkan'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Pilih produknya dulu'; end if;
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into m from menu where id = (it->>'menu_id')::uuid and deleted_at is null;
    if m.id is null then raise exception 'Menu tidak ditemukan'; end if;
    v_qty := greatest((it->>'qty')::int, 1);
    v_hpp := case when m.titipan then coalesce(m.harga_titip, 0)
                  else coalesce((select round(sum(r2.takaran * b.harga_pokok)) from resep r2 join bahan b on b.id = r2.bahan_id where r2.menu_id = m.id and r2.deleted_at is null and r2.varian_id is null), 0) end;
    v_items := v_items || jsonb_build_object('menu_id', m.id, 'nama', m.nama, 'qty', v_qty, 'hpp', v_hpp, 'harga', m.harga_langsung);
    v_th := v_th + v_hpp * v_qty; v_tj := v_tj + m.harga_langsung * v_qty;
  end loop;
  insert into produk_keluar (id, outlet_id, tanggal, jenis, penerima, items, total_hpp, nilai_jual, catatan, nama_pembuat)
    values (v_id, v_outlet, coalesce(nullif(p->>'tanggal', '')::date, (now() at time zone 'Asia/Jakarta')::date), coalesce(p->>'jenis', 'endorse'),
            nullif(trim(p->>'penerima'), ''), v_items, v_th, v_tj, nullif(trim(p->>'catatan'), ''), (select nama from pengguna where id = auth.uid()));
  for r in select ri.bahan_id, sum(ri.takaran * (x->>'qty')::int) jml
             from jsonb_array_elements(v_items) x join resep ri on ri.menu_id = (x->>'menu_id')::uuid and ri.deleted_at is null and ri.varian_id is null
            group by ri.bahan_id loop
    perform geser_stok('asli', v_outlet, r.bahan_id, -r.jml, 'marketing', v_id, 'Marketing ' || coalesce(p->>'penerima', ''));
  end loop;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.hapus_produk_keluar(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d produk_keluar; r record;
begin
  select * into d from produk_keluar where id = p_id and deleted_at is null for update;
  if d.id is null then raise exception 'Data tidak ditemukan'; end if;
  if not (punya_peran('{owner,admin_pusat,finance}') or peran_di_outlet(d.outlet_id, '{spv}')) then raise exception 'Hanya SPV / Akunting'; end if;
  update produk_keluar set deleted_at = now() where id = p_id;
  for r in select bahan_id, sum(jumlah) jml from mutasi_stok where ref_id = p_id and jenis = 'marketing' group by bahan_id loop
    perform geser_stok('asli', d.outlet_id, r.bahan_id, -r.jml, 'koreksi', p_id, 'Batal marketing');
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.isi_nama_manual()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin if tg_op = 'INSERT' then new.nama_pembuat := (select nama from pengguna where id = auth.uid()); end if; new.updated_at := now(); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.isi_nama_titipan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin new.nama_pembuat := (select nama from pengguna where id = auth.uid()); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.persediaan_bulanan(p_outlet uuid, p_periode date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a date := date_trunc('month', p_periode)::date; b date := (date_trunc('month', p_periode) + interval '1 month')::date;
  ta timestamptz := public.awal_op(a); tb timestamptz := public.awal_op(b);
  lap laporan_bulanan; lalu laporan_bulanan; v_awal bigint; s_awal text; v_akhir bigint; s_akhir text;
  v_kir bigint; v_hpp_biaya bigint; v_titip bigint; v_rinci jsonb; v_sistem numeric; o record;
begin
  if not (punya_peran('{owner,admin_pusat,finance,admin_gudang,hrd,manajer_area}') or peran_di_outlet(p_outlet, '{spv}')) then raise exception 'Tidak diizinkan'; end if;
  select * into lap from laporan_bulanan where outlet_id = p_outlet and mode = 'asli' and periode = a and deleted_at is null limit 1;
  select * into lalu from laporan_bulanan where outlet_id = p_outlet and mode = 'asli' and periode = (a - interval '1 month')::date and deleted_at is null limit 1;

  if lap.id is not null then v_awal := lap.persediaan_awal; s_awal := 'laporan terbit';
  elsif lalu.id is not null then v_awal := lalu.persediaan_akhir; s_awal := 'persediaan akhir laporan bulan lalu';
  else
    select persediaan_akhir into v_awal from penutupan_bulan where outlet_id = p_outlet and mode = 'asli' and periode = (a - interval '1 month')::date;
    s_awal := case when v_awal is not null then 'penutupan bulan lalu' end;
    if v_awal is null then
      select total_nilai into v_awal from opname where outlet_id = p_outlet and mode = 'asli' and tanggal < a order by tanggal desc, created_at desc limit 1;
      s_awal := case when v_awal is not null then 'opname terakhir sebelum bulan ini' else 'belum ada (lakukan stok awal)' end;
    end if;
  end if;

  select coalesce(sum(total), 0) into v_kir from kiriman where outlet_id = p_outlet and mode = 'asli' and status = 'diterima' and diterima_at >= ta and diterima_at < tb;
  select coalesce(sum(bo.jumlah), 0), coalesce(jsonb_object_agg(kb.nama, bo.jumlah) filter (where bo.id is not null), '{}')
    into v_hpp_biaya, v_rinci
    from (select kategori_id, sum(jumlah) jumlah, min(id::text)::uuid id from biaya_outlet where outlet_id = p_outlet and mode = 'asli' and deleted_at is null and tanggal >= a and tanggal < b group by kategori_id) bo
    join kategori_biaya kb on kb.id = bo.kategori_id and kb.grup = 'hpp';
  select coalesce(sum((x->>'tagihan')::bigint), 0) into v_titip from jsonb_array_elements(rekap_titipan(p_outlet, a)) x;
  if not coalesce((select (rumus_hpp->>'titipan')::boolean from perusahaan limit 1), true) then v_titip := 0; end if;
  if not coalesce((select (rumus_hpp->>'kiriman_gudang')::boolean from perusahaan limit 1), true) then v_kir := 0; end if;

  -- persediaan akhir: penutupan (Finance) → opname bulan ini → nilai stok sistem
  select persediaan_akhir into v_akhir from penutupan_bulan where outlet_id = p_outlet and mode = 'asli' and periode = a;
  s_akhir := case when v_akhir is not null then 'penutupan bulan (Finance)' end;
  if v_akhir is null then
    select total_nilai into v_akhir from opname where outlet_id = p_outlet and mode = 'asli' and tanggal >= a and tanggal < b order by tanggal desc, created_at desc limit 1;
    s_akhir := case when v_akhir is not null then 'opname bulan ini' end;
  end if;
  select coalesce(sum(greatest(coalesce(s.jumlah, 0) - coalesce((select sum(m.jumlah) from mutasi_stok m
           where m.mode = 'asli' and m.outlet_id = p_outlet and m.bahan_id = bh.id and m.created_at >= tb), 0), 0)
         * coalesce(nullif(bh.harga_jual_gudang, 0), bh.harga_beli, 0) / nullif(bh.konversi, 0)), 0)
    into v_sistem
    from bahan bh left join stok s on s.bahan_id = bh.id and s.outlet_id = p_outlet and s.mode = 'asli'
   where bh.mode = 'asli' and bh.deleted_at is null;
  if lap.id is not null then v_akhir := lap.persediaan_akhir; s_akhir := 'laporan terbit'; end if;
  if v_akhir is null then v_akhir := round(v_sistem); s_akhir := 'perkiraan stok sistem'; end if;

  return jsonb_build_object(
    'periode', a, 'laporan_id', lap.id,
    'awal', v_awal, 'sumber_awal', s_awal,
    'pembelian', case when lap.id is not null then lap.pembelian else v_kir + v_hpp_biaya end,
    'kiriman_gudang', v_kir, 'pembelian_rincian', v_rinci,
    'tagihan_titipan', case when lap.id is not null then lap.tagihan_titipan else v_titip end,
    'akhir', v_akhir, 'sumber_akhir', s_akhir, 'nilai_sistem', round(v_sistem),
    'hpp', coalesce(v_awal, 0) + (case when lap.id is not null then lap.pembelian + lap.tagihan_titipan else v_kir + v_hpp_biaya + v_titip end) - coalesce(v_akhir, 0));
end $function$
;

CREATE OR REPLACE FUNCTION public.rekap_titipan(p_outlet uuid, p_periode date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a date := date_trunc('month', p_periode)::date; b date := (date_trunc('month', p_periode) + interval '1 month')::date; hasil jsonb;
begin
  if not boleh_outlet(p_outlet) then raise exception 'Tidak diizinkan'; end if;
  with m as (select id, nama, produsen, harga_titip from menu where titipan and mode = 'asli' and deleted_at is null),
  jual as (
    select i.menu_id, sum(i.qty) filter (where t.created_at >= (a::timestamp at time zone 'Asia/Jakarta')) bulan_ini, sum(i.qty) sampai_akhir
      from item_transaksi i join transaksi t on t.id = i.transaksi_id
     where t.outlet_id = p_outlet and t.mode = 'asli' and t.status = 'lunas' and t.created_at < (b::timestamp at time zone 'Asia/Jakarta')
     group by i.menu_id
    union all
    select (x->>'menu_id')::uuid, sum((x->>'qty')::int) filter (where pk.tanggal >= a), sum((x->>'qty')::int)
      from produk_keluar pk cross join jsonb_array_elements(pk.items) x where pk.outlet_id = p_outlet and pk.deleted_at is null and pk.tanggal < b group by 1),
  masuk as (
    select menu_id, sum(qty) filter (where tanggal >= a) bulan_ini, sum(qty) sampai_akhir
      from titipan_masuk where outlet_id = p_outlet and tanggal < b group by menu_id)
  select coalesce(jsonb_agg(jsonb_build_object(
      'menu_id', m.id, 'nama', m.nama, 'produsen', coalesce(m.produsen, '-'), 'harga', m.harga_titip,
      'masuk', coalesce(ms.bulan_ini, 0), 'terjual', coalesce(j.bulan_ini, 0),
      'sisa', coalesce(ms.sampai_akhir, 0) - coalesce(j.sampai_akhir, 0),
      'tagihan', coalesce(j.bulan_ini, 0) * m.harga_titip) order by m.produsen, m.nama), '[]')
    into hasil
    from m left join (select menu_id, sum(bulan_ini) bulan_ini, sum(sampai_akhir) sampai_akhir from jual group by menu_id) j on j.menu_id = m.id left join masuk ms on ms.menu_id = m.id;
  return hasil;
end $function$
;

CREATE OR REPLACE FUNCTION public.proyeksi_laporan(p_outlet uuid, p_periode date, p_mode mode_data DEFAULT 'asli'::mode_data)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  a timestamptz := public.awal_op(date_trunc('month', p_periode)::date);
  b timestamptz := public.awal_op((date_trunc('month', p_periode) + interval '1 month')::date);
  hasil jsonb;
begin
  with trx as (
    select t.id, t.kanal, t.subtotal, t.diskon, t.total, public.tgl_op(t.created_at) tgl
      from transaksi t
     where t.outlet_id = p_outlet and t.mode = p_mode and t.status = 'lunas' and t.created_at >= a and t.created_at < b
  ),
  bayar as (
    select t.id, coalesce(sum(p.nominal) filter (where p.metode = 'tunai'), 0)::numeric tunai, coalesce(sum(p.nominal), 0)::numeric semua
      from trx t left join pembayaran p on p.transaksi_id = t.id
     where t.kanal = 'langsung' group by t.id
  ),
  baris as (
    select case when t.kanal = 'langsung' then 'tunai' else t.kanal::text end k,
           case when t.kanal = 'langsung' then round(t.subtotal * case when x.semua > 0 then x.tunai / x.semua else 1 end) else t.subtotal end v
      from trx t left join bayar x on x.id = t.id
    union all
    select 'non_tunai', t.subtotal - round(t.subtotal * case when x.semua > 0 then x.tunai / x.semua else 1 end)
      from trx t join bayar x on x.id = t.id
  ),
  harian_trx as (select tgl, sum(subtotal) jual, sum(diskon) diskon, count(*) n from trx group by tgl),
  kir as (
    select (k.diterima_at at time zone 'Asia/Jakarta')::date tgl, k.total
      from kiriman k where k.outlet_id = p_outlet and k.mode = p_mode and k.status = 'diterima' and k.diterima_at >= a and k.diterima_at < b
  ),
  bia_all as (
    select bo.tanggal tgl, kb.nama, kb.urutan, kb.grup, bo.jumlah, bo.sumber
      from biaya_outlet bo join kategori_biaya kb on kb.id = bo.kategori_id
     where bo.outlet_id = p_outlet and bo.mode = p_mode and bo.deleted_at is null
       and bo.tanggal >= date_trunc('month', p_periode)::date and bo.tanggal < (date_trunc('month', p_periode) + interval '1 month')::date
  ),
  bia as (select * from bia_all where grup = 'beban'),
  hpp as (select * from bia_all where grup = 'hpp'),
  nilai as (
    select coalesce(sum(greatest(coalesce(s.jumlah, 0) - coalesce((select sum(m.jumlah) from mutasi_stok m
             where m.mode = p_mode and m.outlet_id = p_outlet and m.bahan_id = bh.id and m.created_at >= b), 0), 0)
           * coalesce(nullif(bh.harga_jual_gudang, 0), bh.harga_beli, 0) / nullif(bh.konversi, 0)), 0) v
      from bahan bh left join stok s on s.bahan_id = bh.id and s.outlet_id = p_outlet and s.mode = p_mode
     where bh.mode = p_mode and bh.deleted_at is null
  )
  select jsonb_build_object(
    'jumlah_transaksi', (select count(*) from trx),
    'pendapatan', (select coalesce(jsonb_object_agg(k, v), '{}') from (select k, sum(v) v from baris group by k) z),
    'diskon', (select coalesce(sum(diskon), 0) from trx),
    'pembelian', (select coalesce(sum(total), 0) from kir) + (select coalesce(sum(jumlah), 0) from hpp),
    'pembelian_rincian', jsonb_build_object('kiriman_gudang', (select coalesce(sum(total), 0) from kir))
       || (select coalesce(jsonb_object_agg(nama, j), '{}') from (select nama, sum(jumlah) j from hpp group by nama) z),
    'opname', (select jsonb_build_object('tanggal', o.tanggal, 'nilai', o.total_nilai) from opname o
                where o.outlet_id = p_outlet and o.mode = p_mode and o.tanggal >= date_trunc('month', p_periode)::date
                  and o.tanggal < (date_trunc('month', p_periode) + interval '1 month')::date order by o.tanggal desc, o.created_at desc limit 1),
    'jumlah_kiriman', (select count(*) from kir),
    'persediaan_akhir_sistem', (select round(v) from nilai),
    'beban', (select coalesce(jsonb_agg(jsonb_build_object('nama', nama, 'jumlah', j) order by u), '[]') from (select nama, min(urutan) u, sum(jumlah) j from bia group by nama) z),
    'harian', (select coalesce(jsonb_agg(jsonb_build_object('tanggal', d, 'penjualan', coalesce(h.jual, 0), 'diskon', coalesce(h.diskon, 0), 'transaksi', coalesce(h.n, 0),
                 'pembelian', (select coalesce(sum(total), 0) from kir where kir.tgl = d) + (select coalesce(sum(jumlah), 0) from hpp where hpp.tgl = d),
                 'biaya', (select coalesce(sum(jumlah), 0) from bia where bia.tgl = d),
                 'kas_keluar', (select coalesce(sum(jumlah), 0) from bia_all where bia_all.tgl = d and sumber = 'laci')) order by d), '[]')
               from generate_series(date_trunc('month', p_periode)::date, (date_trunc('month', p_periode) + interval '1 month - 1 day')::date, interval '1 day') g(d)
               left join harian_trx h on h.tgl = g.d::date
              where g.d::date <= current_date)
  ) into hasil;
  return hasil;
end $function$
;

DROP TRIGGER IF EXISTS isi_nama_titipan ON public.titipan_masuk;
CREATE TRIGGER isi_nama_titipan BEFORE INSERT ON public.titipan_masuk FOR EACH ROW EXECUTE FUNCTION isi_nama_titipan();
DROP TRIGGER IF EXISTS isi_nama_manual ON public.penjualan_manual;
CREATE TRIGGER isi_nama_manual BEFORE INSERT OR UPDATE ON public.penjualan_manual FOR EACH ROW EXECUTE FUNCTION isi_nama_manual();
DROP TRIGGER IF EXISTS log_penjualan_manual ON public.penjualan_manual;
CREATE TRIGGER log_penjualan_manual AFTER INSERT OR DELETE OR UPDATE ON public.penjualan_manual FOR EACH ROW EXECUTE FUNCTION catat_log_sdm();
DROP TRIGGER IF EXISTS log_produk_keluar ON public.produk_keluar;
CREATE TRIGGER log_produk_keluar AFTER INSERT OR DELETE OR UPDATE ON public.produk_keluar FOR EACH ROW EXECUTE FUNCTION catat_log_sdm();

-- constraint produksi: mutasi_stok.jenis menerima 'marketing' (produk keluar)
ALTER TABLE public.mutasi_stok DROP CONSTRAINT IF EXISTS mutasi_stok_jenis_check;
ALTER TABLE public.mutasi_stok ADD CONSTRAINT mutasi_stok_jenis_check CHECK ((jenis = ANY (ARRAY['kiriman_keluar'::text, 'kiriman_masuk'::text, 'kiriman_batal'::text, 'opname'::text, 'pembelian'::text, 'pemakaian'::text, 'koreksi'::text, 'void'::text, 'waste'::text, 'transfer_keluar'::text, 'transfer_masuk'::text, 'marketing'::text])));
