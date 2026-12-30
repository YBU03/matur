-- Data sintetis di sekitar "sekarang" untuk uji pembanding omzet_hari_ini (termasuk batas tutup buku 03.00 WIB & kemarin pada jam yang sama).
set session_replication_role = replica;
update outlet set tampil_dashboard_pos = true;
do $$
declare o record; s uuid; i int; n int := 5000;
begin
  for o in select id from outlet loop
    select id into s from sesi_kas where outlet_id = o.id limit 1;
    for i in 1..60 loop
      n := n + 1;
      insert into transaksi(outlet_id, sesi_kas_id, nomor, kanal, subtotal, diskon, total, status, created_at)
      values (o.id, s, n, 'langsung', 10000 + i*517, 0, 10000 + i*517, case when i%11=0 then 'void' when i%13=0 then 'dihapus' else 'lunas' end,
              now() - (i * interval '47 minutes 3.5 seconds'));
    end loop;
    -- tepat di batas awal hari operasional dan 1 mikrodetik sebelumnya
    insert into transaksi(outlet_id, sesi_kas_id, nomor, kanal, subtotal, diskon, total, status, created_at) values
      (o.id, s, n+1, 'langsung', 77777, 0, 77777, 'lunas', public.awal_op(public.tgl_op(now()))),
      (o.id, s, n+2, 'langsung', 11111, 0, 11111, 'lunas', public.awal_op(public.tgl_op(now())) - interval '1 microsecond');
  end loop;
end $$;
