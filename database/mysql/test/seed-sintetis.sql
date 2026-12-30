-- Data SINTETIS untuk gladi M6 di sandbox lokal (bukan data produksi). Menguji tipe sulit:
-- bigint rupiah, numeric pecahan, jsonb berisi desimal, array uuid/teks, enum, timestamptz sekitar tutup buku 03.00 WIB,
-- teks unicode/emoji/kutip, NULL, dan baris terhapus (deleted_at).
set session_replication_role = replica; -- lewati trigger siaran/stok (data langsung); FK tetap diverifikasi terpisah
do $$
declare o uuid[]; k uuid; kb uuid; ksr uuid; s uuid; m uuid[]; b uuid[]; t uuid; i int; j int;
begin
  select array_agg(id order by nama) into o from outlet;
  select pengguna_id into ksr from penugasan where peran in ('kasir','owner') order by peran limit 1;
  insert into kategori_menu(nama) values ('Kopi ☕ "Series"') returning id into k;
  insert into kategori_biaya(nama, urutan) values ('Gladi Es Kristal', 99) returning id into kb;
  select array_agg(x) into m from (select gen_random_uuid() x from generate_series(1,12)) z;
  for i in 1..12 loop
    insert into menu(id, nama, kategori_id, harga_langsung, harga_ojol, aktif) values (m[i], 'Menu '||i||case when i=3 then ' (Kopi Susu Keluarga)' when i=5 then ' Matcha – Latte' else '' end, k, 15000+i*1000, 18000+i*1000, true);
    insert into varian(menu_id, grup, nama, tambahan_harga) values (m[i], 'Gula', 'Less Sugar', 0), (m[i], 'Extra', 'Extra Shot', 4000);
  end loop;
  select array_agg(x) into b from (select gen_random_uuid() x from generate_series(1,8)) z;
  for i in 1..8 loop
    insert into bahan(id, nama, satuan_beli, satuan_pakai, harga_pokok) values (b[i], 'Bahan '||i, 'pack', 'gram', 170.2 + i/3.0);
    for j in 1..12 loop if (i+j)%3=0 then insert into resep(menu_id, bahan_id, takaran) values (m[j], b[i], round((7.5 + i*0.125)::numeric, 4)); end if; end loop;
  end loop;
  for i in 1..array_length(o,1) loop
    insert into sesi_kas(outlet_id, kasir_id, modal_laci, dibuka_at) values (o[i], ksr, 200000, '2026-11-30 19:00:00+00') returning id into s;
    for j in 1..400 loop
      insert into transaksi(outlet_id, sesi_kas_id, nomor, kanal, subtotal, diskon, total, status, created_at, catatan)
      values (o[i], s, j, (array['langsung','gofood','grabfood','ruma_app']::kanal_jual[])[1+j%4], 23000*(1+j%3), case when j%10=0 then 5000 else 0 end,
              23000*(1+j%3) - case when j%10=0 then 5000 else 0 end, case when j%37=0 then 'void' else 'lunas' end,
              timestamptz '2026-11-30 19:59:59.999999+00' + (j * interval '17 minutes 13.123457 seconds'),
              case when j%50=0 then E'Catatan “kutip” \' dan emoji 🍵' end)
      returning id into t;
      insert into item_transaksi(transaksi_id, menu_id, varian_ids, nama, qty, harga, hpp_teoritis)
      values (t, m[1+j%12], case when j%2=0 then array[(select id from varian where menu_id=m[1+j%12] and nama='Extra Shot')] else '{}'::uuid[] end, 'Menu '||(1+j%12), 1+j%3, 23000, 7123);
      insert into pembayaran(transaksi_id, metode, nominal, diterima) values (t, (array['tunai','qris']::metode_bayar[])[1+j%2], 23000*(1+j%3) - case when j%10=0 then 5000 else 0 end, null);
      if j%5=0 then insert into mutasi_stok(outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan) values (o[i], b[1+j%8], -(j*0.333333)::numeric, 'pemakaian', t, 'POS #'||j); end if;
    end loop;
    for j in 1..30 loop
      insert into biaya_outlet(outlet_id, kategori_id, jumlah, tanggal, keterangan, deleted_at) values (o[i], kb, 48000+j, date '2026-12-01' + j - 1, 'Es batu '||j, case when j=30 then now() end);
      insert into penjualan_manual(outlet_id, tanggal, kanal, jenis, jumlah) values (o[i], date '2026-12-01' + j - 1, 'gofood', 'platform', 123456+j);
    end loop;
    insert into laporan_bulanan(outlet_id, periode, nama_outlet, karyawan, pendapatan, beban)
      values (o[i], '2026-11-01', 'Outlet '||i, array['Andhika','Maya "M"'], '[{"nama":"Penjualan tunai","jumlah":45178500.75},{"nama":"Pecahan","jumlah":0.1234567890123}]', '[{"nama":"Biaya Gaji","jumlah":10335722}]');
  end loop;
end $$;
