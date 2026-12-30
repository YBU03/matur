-- Definisi produksi promo_internal.simpan / pesan / mitra (dibaca lewat SELECT pg_get_functiondef, 30 Des 2026).
-- Baseline sandbox lebih lama (tanpa gratis/subsidi pada simpan, batas_diskon/dasar_minimum/kanal_ids).
-- HANYA untuk PostgreSQL sandbox pembanding; jangan dijalankan di produksi.

CREATE OR REPLACE FUNCTION promo_internal.mitra(o uuid, d date, s date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare hr_ini date := public.tgl_op(now());
begin
 if o is null or not (public.peran_di_outlet(o, '{mitra}') or promo_internal.pusat()) then raise exception 'Tidak diizinkan'; end if;
 if d is null or s is null or s < d or s - d > 92 then raise exception 'Pilih periode maksimal 92 hari'; end if;
 return jsonb_build_object(
  'hari_ini', hr_ini,
  'promo', coalesce((select jsonb_agg(jsonb_build_object(
    'id', r.id, 'nama', r.nama, 'aktif', r.aktif, 'cakupan', coalesce(r.cakupan, 'item'), 'nilai_voucher', r.nilai_voucher, 'minimum_belanja', r.minimum_belanja, 'batas_diskon', r.batas_diskon, 'dasar_minimum', r.dasar_minimum, 'kanal_ids', r.kanal_ids,
    'mulai', r.mulai, 'selesai', r.selesai, 'jam_mulai', r.jam_mulai, 'jam_selesai', r.jam_selesai, 'slot', r.slot, 'hari', r.hari,
    'semua_outlet', r.semua_outlet, 'outlet_ids', '[]'::jsonb, 'kuota', r.kuota, 'per_menu', r.per_menu, 'bersama', r.bersama, 'boleh_manual', r.boleh_manual,
    'subsidi', r.subsidi, 'nama_subsidi', r.nama_subsidi, 'versi', r.versi,
    'aturan', coalesce((select jsonb_agg(a || jsonb_build_object('menu_nama', m.nama, 'kemasan', to_jsonb(m)->>'kemasan', 'harga_langsung', m.harga_langsung, 'harga_ojol', m.harga_ojol))
      from jsonb_array_elements(r.aturan) a left join public.menu m on m.id = (a->>'menu_id')::uuid), '[]'::jsonb),
    'berakhir_at', promo_internal.akhir_slot(r, now()),
    'sisa_kuota', promo_internal.sisa_kuota(r, o, hr_ini)
   ) order by r.mulai desc, r.nama)
   from promo_internal.promo r
   where r.aktif and (r.semua_outlet or o = any(r.outlet_ids)) and r.selesai >= hr_ini - 60), '[]'::jsonb),
  'kuota', coalesce((select jsonb_agg(z order by z->>'tanggal' desc, z->>'promo', z->>'menu') from (
   select jsonb_build_object('tanggal', tanggal, 'promo_id', promo_id, 'promo', promo, 'outlet', outlet, 'menu', menu, 'kuota', kuota,
    'terpakai', max(kumulatif), 'habis_at', min(waktu) filter (where kumulatif >= kuota)) z
   from (
    select r.tanggal, x.id promo_id, x.nama promo, x.kuota,
     case when x.bersama then 'Semua outlet (kuota bersama)' else 'Outlet ini' end outlet,
     case when x.per_menu then coalesce(m.nama, 'Menu') else null end menu,
     t.created_at waktu,
     sum(q.n) over (partition by x.id, r.tanggal, case when x.bersama then null else r.outlet_id end, q.k order by t.created_at, t.id) kumulatif,
     r.outlet_id
    from promo_internal.pesanan r
    join promo_internal.promo x on x.id = r.promo_id and x.kuota is not null and x.aktif and (x.semua_outlet or o = any(x.outlet_ids))
    join public.transaksi t on t.id = r.transaksi_id
    cross join lateral (select case when x.per_menu then e.key else 'semua' end k, sum(e.value::integer) n from jsonb_each_text(r.rincian) e group by 1) q
    left join public.menu m on x.per_menu and m.id::text = q.k
    where r.status = 'pakai' and r.tanggal between d and s and (x.bersama or r.outlet_id = o)
   ) a group by tanggal, promo_id, promo, outlet, menu, kuota
  ) b), '[]'::jsonb),
  'pemakaian', coalesce((select jsonb_agg(jsonb_build_object('tanggal', tanggal, 'promo_id', promo_id, 'promo', promo, 'transaksi', trx, 'item', item, 'potongan', potongan, 'subsidi', subsidi) order by tanggal desc, promo)
   from (
    select r.tanggal, r.promo_id, r.snapshot->>'nama' promo, count(*) trx,
     sum((select sum(v::integer) from jsonb_each_text(r.rincian) e(k, v))) item, sum(r.diskon) potongan,
     bool_or(coalesce((r.snapshot->>'subsidi')::boolean, false)) subsidi
    from promo_internal.pesanan r join public.transaksi t on t.id = r.transaksi_id
    where r.status = 'pakai' and r.outlet_id = o and r.tanggal between d and s and t.status = 'lunas'
    group by r.tanggal, r.promo_id, r.snapshot->>'nama'
   ) p), '[]'::jsonb)
 );
end $function$;

CREATE OR REPLACE FUNCTION promo_internal.pesan(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x promo_internal.promo; iz matur_internal.pos_izin; o uuid:=(p->>'outlet_id')::uuid; dev uuid; it jsonb; a jsonb; vids uuid[]; harga bigint; unit_diskon bigint; eligible bigint:=0; sub bigint:=0; pot bigint:=0; pot_awal bigint:=0; rin jsonb:='{}'; k jsonb; r promo_internal.pesanan; sisa jsonb; lokal timestamp:=clock_timestamp() at time zone 'Asia/Jakarta'; sisa_k jsonb; kk text; dapat integer; lebih jsonb:='{}';
begin
 if not promo_internal.akses(o) then raise exception 'Tidak diizinkan'; end if;
 if coalesce((p->>'sinkron_offline')::boolean,false) then raise exception 'Promo membutuhkan internet'; end if;
 dev:=pos_kas_internal.perangkat_langsung(o,p->>'device_token');
 select * into iz from matur_internal.pos_izin where id=(p->>'izin_id')::uuid and sesi_id=(p->>'sesi_id')::uuid and perangkat_id=dev;
 if iz.id is null or iz.ditarik_at is not null or iz.sampai_at<=clock_timestamp() or iz.token_hash is distinct from encode(extensions.digest(p->>'pos_token','sha256'),'hex') or not exists(select 1 from public.sesi_kas where id=iz.sesi_id and outlet_id=o and ditutup_at is null) then raise exception 'Sesi POS berubah. Muat ulang kasir'; end if;
 select * into x from promo_internal.promo where id=(p->>'promo_id')::uuid for update;
 if x.id is null or x.diarsipkan_at is not null or not x.aktif or not (x.semua_outlet or o=any(x.outlet_ids)) or promo_internal.akhir_slot(x, clock_timestamp()) is null then raise exception 'Promo tidak aktif untuk outlet/waktu ini'; end if;
 if cardinality(x.kanal_ids)>0 and not (coalesce(p->>'kanal','')=any(x.kanal_ids)) then raise exception 'Promo tidak berlaku untuk kanal ini';end if;
 if not x.boleh_manual and coalesce((p->>'diskon')::bigint,0)>0 then raise exception 'Promo ini tidak dapat digabung diskon manual'; end if;
 if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 200 then raise exception 'Keranjang tidak valid'; end if;
 k:=promo_internal.keranjang(p);
 -- Explicit retry ID prevents duplicate reservations after a lost response.
 select * into r from promo_internal.pesanan where id=(p->>'request_id')::uuid;
 if r.id is not null then
  if r.pengguna_id<>auth.uid() or r.promo_id<>x.id or r.outlet_id<>o or r.keranjang<>k or r.izin_id<>iz.id then raise exception 'ID reservasi sudah digunakan'; end if;
  if r.status<>'pesan' or r.sampai_at<=clock_timestamp() then raise exception 'Reservasi berakhir. Pilih promo kembali'; end if;
  return jsonb_build_object('id',r.id,'nama',r.snapshot->>'nama','diskon',r.diskon,'subtotal',r.subtotal,'sampai_at',r.sampai_at,'sisa',r.snapshot->'sisa','subsidi',coalesce((r.snapshot->>'subsidi')::boolean,false),'nama_subsidi',r.snapshot->>'nama_subsidi','cakupan',coalesce(r.snapshot->>'cakupan','item'),'nilai_voucher',r.snapshot->'nilai_voucher','minimum_belanja',r.snapshot->'minimum_belanja','batas_diskon',r.snapshot->'batas_diskon','dasar_minimum',r.snapshot->'dasar_minimum','kanal_ids',r.snapshot->'kanal_ids','diskon_sebelum_batas',r.snapshot->'diskon_sebelum_batas','rincian',r.rincian,'lebih',coalesce(r.snapshot->'lebih','{}'::jsonb));
 end if;
 sisa_k:=case when x.kuota is not null and coalesce(x.cakupan,'item')<>'transaksi' then promo_internal.sisa_kuota(x,o,public.tgl_op(clock_timestamp())) end;
 for it in select * from jsonb_array_elements(p->'items') loop
  if (it->>'qty')::integer is null or (it->>'qty')::integer not between 1 and 999 then raise exception 'Jumlah tidak valid'; end if;
  if iz.katalog#>array['menu',it->>'menu_id'] is null or not exists(select 1 from public.menu where id=(it->>'menu_id')::uuid and aktif and deleted_at is null and mode='asli') then raise exception 'Menu tidak tersedia'; end if;
  vids:=coalesce((select array_agg(v::uuid) from jsonb_array_elements_text(coalesce(it->'varian_ids','[]')) v),'{}');
  perform matur_internal.cek_varian_berulang((it->>'menu_id')::uuid,vids);
  if exists(select 1 from unnest(vids) v where iz.katalog#>array['varian',v::text] is null or not exists(select 1 from public.varian where id=v and menu_id=(it->>'menu_id')::uuid and deleted_at is null)) then raise exception 'Varian tidak tersedia'; end if;
  harga:=(iz.katalog#>>array['menu',it->>'menu_id',case when p->>'kanal' in ('gofood','grabfood','shopeefood','tiktok') then 'ojol' else 'langsung' end])::bigint + coalesce((select sum((iz.katalog#>>array['varian',v::text])::bigint) from unnest(vids) v),0);
  sub:=sub+harga*(it->>'qty')::integer;
  select v into a from jsonb_array_elements(x.aturan) v where v->>'menu_id'=it->>'menu_id' and coalesce((select array_agg(w::uuid) from jsonb_array_elements_text(coalesce(v->'varian_ids','[]')) w),'{}') <@ vids;
  if a is not null then
   eligible:=eligible+harga*(it->>'qty')::integer;
   unit_diskon:=case a->>'jenis' when 'gratis' then harga when 'persen' then floor(harga*(a->>'nilai')::numeric/100)::bigint when 'potongan' then least(harga,(a->>'nilai')::bigint) else greatest(harga-(a->>'nilai')::bigint,0) end;
   if unit_diskon>0 then
    dapat:=(it->>'qty')::integer;
    if sisa_k is not null then
     kk:=case when x.per_menu then it->>'menu_id' else 'semua' end;
     dapat:=least(dapat,greatest(coalesce((sisa_k->>kk)::integer,0),0));
     sisa_k:=sisa_k||jsonb_build_object(kk,coalesce((sisa_k->>kk)::integer,0)-dapat);
     if dapat<(it->>'qty')::integer then lebih:=lebih||jsonb_build_object(it->>'menu_id',coalesce((lebih->>(it->>'menu_id'))::integer,0)+(it->>'qty')::integer-dapat); end if;
    end if;
    if dapat>0 then pot:=pot+unit_diskon*dapat; rin:=rin||jsonb_build_object(it->>'menu_id',coalesce((rin->>(it->>'menu_id'))::integer,0)+dapat); end if;
   end if;
  end if;
 end loop;
 if x.dasar_minimum='keranjang' then
  if sub<x.minimum_belanja then raise exception 'Minimum total belanja Rp% (sebelum potongan)',x.minimum_belanja;end if;
 elsif eligible<x.minimum_belanja then raise exception 'Minimum belanja menu terpilih Rp% (sebelum potongan)',x.minimum_belanja;end if;
 if x.cakupan='transaksi' then
  -- Eligibility only: never multiply this amount by line count or quantity.
  pot:=least(x.nilai_voucher,eligible);
  rin:=case when pot>0 then jsonb_build_object('voucher',1) else '{}'::jsonb end;
 end if;
 pot_awal:=pot;
 if x.batas_diskon is not null then pot:=least(pot,x.batas_diskon);end if;
 if pot<=0 and lebih<>'{}'::jsonb then raise exception 'Kuota promo tidak cukup (sisa 0). Kurangi jumlah atau pilih promo lain'; end if;
 if pot<=0 then raise exception 'Tidak ada item yang memenuhi promo'; end if;
 if sub-pot-greatest(coalesce((p->>'diskon')::bigint,0),0)<0 or (sub-pot-greatest(coalesce((p->>'diskon')::bigint,0),0)=0 and not x.subsidi) then raise exception 'Total pembayaran harus lebih dari nol'; end if;
 sisa:=promo_internal.cek_kuota(x,o,public.tgl_op(clock_timestamp()),rin);
 r.id:=(p->>'request_id')::uuid;
 r.sampai_at:=least(clock_timestamp()+interval '15 minutes',promo_internal.akhir_slot(x, clock_timestamp()),public.awal_op(public.tgl_op(clock_timestamp())+1));
 insert into promo_internal.pesanan(id,promo_id,pengguna_id,outlet_id,sesi_id,izin_id,tanggal,sampai_at,keranjang,katalog,subtotal,diskon,rincian,snapshot)
 values(r.id,x.id,auth.uid(),o,iz.sesi_id,iz.id,public.tgl_op(clock_timestamp()),r.sampai_at,k,iz.katalog,sub,pot,rin,jsonb_build_object('id',x.id,'nama',x.nama,'versi',x.versi,'aturan',x.aturan,'diskon',pot,'sisa',sisa,'subsidi',x.subsidi,'nama_subsidi',x.nama_subsidi,'cakupan',x.cakupan,'nilai_voucher',x.nilai_voucher,'minimum_belanja',x.minimum_belanja,'batas_diskon',x.batas_diskon,'dasar_minimum',x.dasar_minimum,'kanal_ids',x.kanal_ids,'diskon_sebelum_batas',pot_awal,'lebih',lebih));
 return jsonb_build_object('id',r.id,'nama',x.nama,'diskon',pot,'subtotal',sub,'sampai_at',r.sampai_at,'sisa',sisa,'subsidi',x.subsidi,'nama_subsidi',x.nama_subsidi,'cakupan',x.cakupan,'nilai_voucher',x.nilai_voucher,'minimum_belanja',x.minimum_belanja,'batas_diskon',x.batas_diskon,'dasar_minimum',x.dasar_minimum,'kanal_ids',x.kanal_ids,'diskon_sebelum_batas',pot_awal,'rincian',rin,'lebih',lebih);
end $function$;

CREATE OR REPLACE FUNCTION promo_internal.simpan(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x promo_internal.promo; lama jsonb; ids uuid[]; a jsonb; vid uuid; mid uuid; n integer;
begin
 if auth.uid() is null then raise exception 'Masuk terlebih dahulu'; end if;
 ids:=coalesce((select array_agg(distinct v::uuid) from jsonb_array_elements_text(p->'outlet_ids') v),'{}');
 if not promo_internal.pusat() then
  if coalesce((p->>'semua_outlet')::boolean,false) or cardinality(ids)<>1 or not promo_internal.kelola(ids[1]) then raise exception 'SPV hanya boleh mengatur outlet sendiri'; end if;
 end if;
 if cardinality(ids)=0 and not coalesce((p->>'semua_outlet')::boolean,false) then raise exception 'Pilih minimal satu outlet'; end if;
 if exists(select 1 from unnest(ids) v where not exists(select 1 from public.outlet o where o.id=v and o.deleted_at is null)) then raise exception 'Outlet tidak tersedia'; end if;
 if jsonb_typeof(p->'aturan') is distinct from 'array' or jsonb_array_length(p->'aturan') not between 1 and 200 then raise exception 'Tambahkan aturan menu (maksimal 200)'; end if;
 if (select count(distinct v->>'menu_id') from jsonb_array_elements(p->'aturan') v)<>jsonb_array_length(p->'aturan') then raise exception 'Satu aturan per menu/kemasan'; end if;
 for a in select * from jsonb_array_elements(p->'aturan') loop
  mid:=(a->>'menu_id')::uuid; n:=(a->>'nilai')::integer;
  if mid is null or not exists(select 1 from public.menu where id=mid and aktif and deleted_at is null and mode='asli') then raise exception 'Menu tidak tersedia'; end if;
  if a->>'jenis' is null or a->>'jenis' not in ('persen','potongan','harga_akhir','gratis') or n is null or n<=0 or (a->>'jenis'='persen' and n>100) then raise exception 'Nilai promo tidak valid'; end if;
  if jsonb_typeof(coalesce(a->'varian_ids','[]'))<>'array' then raise exception 'Varian tidak valid'; end if;
  for vid in select v::uuid from jsonb_array_elements_text(coalesce(a->'varian_ids','[]')) v loop
   if not exists(select 1 from public.varian where id=vid and menu_id=mid and deleted_at is null) then raise exception 'Varian tidak sesuai menu'; end if;
  end loop;
 end loop;
 if nullif(p->>'id','') is not null then
  select * into x from promo_internal.promo where id=(p->>'id')::uuid for update;
  if x.id is null then raise exception 'Promo tidak ditemukan'; end if;
  if not promo_internal.pusat() and (x.semua_outlet or cardinality(x.outlet_ids)<>1 or not promo_internal.kelola(x.outlet_ids[1])) then raise exception 'Tidak berwenang mengubah promo ini'; end if;
  if x.diarsipkan_at is not null then raise exception 'Promo diarsipkan. Pulihkan dahulu sebelum mengedit'; end if;
  if x.versi is distinct from (p->>'versi')::integer then raise exception 'Promo diubah pengguna lain. Muat ulang'; end if;
  lama:=to_jsonb(x);
 else x.id:=gen_random_uuid(); x.versi:=0; end if;
 insert into promo_internal.promo(id,nama,aktif,mulai,selesai,jam_mulai,jam_selesai,semua_outlet,outlet_ids,aturan,kuota,per_menu,bersama,boleh_manual,versi,diubah_oleh)
 values(x.id,trim(p->>'nama'),coalesce((p->>'aktif')::boolean,false),(p->>'mulai')::date,(p->>'selesai')::date,
 (p->>'jam_mulai')::time,(p->>'jam_selesai')::time,coalesce((p->>'semua_outlet')::boolean,false),ids,p->'aturan',nullif(p->>'kuota','')::integer,
 coalesce((p->>'per_menu')::boolean,false),coalesce((p->>'bersama')::boolean,false),coalesce((p->>'boleh_manual')::boolean,false),x.versi+1,auth.uid())
 on conflict(id) do update set nama=excluded.nama,aktif=excluded.aktif,mulai=excluded.mulai,selesai=excluded.selesai,jam_mulai=excluded.jam_mulai,jam_selesai=excluded.jam_selesai,semua_outlet=excluded.semua_outlet,outlet_ids=excluded.outlet_ids,aturan=excluded.aturan,kuota=excluded.kuota,per_menu=excluded.per_menu,bersama=excluded.bersama,boleh_manual=excluded.boleh_manual,versi=excluded.versi,diubah_at=now(),diubah_oleh=auth.uid();
 if exists(select 1 from jsonb_array_elements(p->'aturan') ar where ar->>'jenis'='gratis') and not coalesce((p->>'subsidi')::boolean,false) then raise exception 'Gratis harus memakai subsidi'; end if;
 update promo_internal.promo set subsidi=coalesce((p->>'subsidi')::boolean,false),nama_subsidi=coalesce(nullif(trim(p->>'nama_subsidi'),''),'Subsidi Kantor') where id=x.id;
 update promo_internal.promo set cakupan=coalesce(p->>'cakupan','item'),nilai_voucher=case when p->>'cakupan'='transaksi' then (p->>'nilai_voucher')::bigint end,minimum_belanja=coalesce((p->>'minimum_belanja')::bigint,0),per_menu=case when p->>'cakupan'='transaksi' then false else coalesce((p->>'per_menu')::boolean,false) end where id=x.id;
 if jsonb_typeof(p->'slot') = 'array' and jsonb_array_length(p->'slot') > 0 then
  if jsonb_array_length(p->'slot') > 6 then raise exception 'Maksimal 6 slot jam per promo'; end if;
  if exists(select 1 from jsonb_array_elements(p->'slot') s where coalesce(s->>'mulai','') !~ '^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$' or coalesce(s->>'selesai','') !~ '^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$' or (s->>'mulai')::time = (s->>'selesai')::time) then
   raise exception 'Jam promo tidak valid (jam mulai dan selesai harus berbeda)'; end if;
  update promo_internal.promo set slot = (select jsonb_agg(jsonb_build_object('mulai', to_char((s->>'mulai')::time,'HH24:MI:SS'), 'selesai', to_char((s->>'selesai')::time,'HH24:MI:SS')) order by (s->>'mulai')::time) from jsonb_array_elements(p->'slot') s) where id = x.id;
 else
  update promo_internal.promo set slot = jsonb_build_array(jsonb_build_object('mulai', to_char(jam_mulai,'HH24:MI:SS'), 'selesai', to_char(jam_selesai,'HH24:MI:SS'))) where id = x.id;
 end if;
 if jsonb_typeof(p->'hari') = 'array' then
  if jsonb_array_length(p->'hari') = 0 or exists(select 1 from jsonb_array_elements_text(p->'hari') h where h !~ '^[1-7]$') then raise exception 'Pilih minimal satu hari'; end if;
  update promo_internal.promo set hari = (select array_agg(distinct h::smallint order by h::smallint) from jsonb_array_elements_text(p->'hari') h) where id = x.id;
 elsif nullif(p->>'id','') is null then
  update promo_internal.promo set hari = '{1,2,3,4,5,6,7}' where id = x.id;
 end if;
 -- A scope change must not leave old doubled reservations redeemable.
 if coalesce(x.cakupan,'item')<>coalesce(p->>'cakupan','item') then
  update promo_internal.pesanan set status='lepas' where promo_id=x.id and status='pesan';
 end if;

 update promo_internal.promo set
  batas_diskon=case when p ? 'batas_diskon' then nullif(p->>'batas_diskon','')::bigint else batas_diskon end,
  dasar_minimum=case when p ? 'dasar_minimum' then p->>'dasar_minimum' else dasar_minimum end,
  kanal_ids=case when p ? 'kanal_ids' then coalesce((select array_agg(distinct v) from jsonb_array_elements_text(p->'kanal_ids') v),'{}') else kanal_ids end
 where id=x.id;
 -- Never allow a previously issued uncapped/other-channel quote to bypass new constraints.
 if exists(select 1 from promo_internal.promo r where r.id=x.id and (r.batas_diskon,r.dasar_minimum,r.kanal_ids) is distinct from (x.batas_diskon,coalesce(x.dasar_minimum,'menu'),coalesce(x.kanal_ids,'{}'))) then
  update promo_internal.pesanan set status='lepas' where promo_id=x.id and status='pesan';
 end if;
 insert into public.log_aktivitas(pengguna_id,aksi,entitas,entitas_id,nilai_lama,nilai_baru) select auth.uid(),'atur_promo','promo',x.id::text,lama,to_jsonb(r) from promo_internal.promo r where r.id=x.id;
 return x.id;
end $function$;
