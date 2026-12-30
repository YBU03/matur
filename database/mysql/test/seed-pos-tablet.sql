-- Perangkat POS tablet SINTETIS untuk uji pembanding checkout (rahasia perangkat: "rahasia-uji", token POS: "token-uji").
do $$
declare o uuid; tab uuid; own uuid; dev uuid := gen_random_uuid(); m record;
begin
  select id into o from outlet order by nama limit 1;
  select id into tab from pengguna where email = 'tablet@uji.lokal';
  select pengguna_id into own from penugasan where peran = 'owner' limit 1;
  update pengguna set akun_tablet = true where id = tab;
  update outlet set katalog_bersama = true, qris_mode = coalesce(qris_mode, 'statis') where id = o;
  insert into matur_internal.pos_outlet_akses(outlet_id, username, password_hash, aktif, admin_id, diubah_at)
    values (o, 'uji-outlet', 'x', true, own, now() - interval '1 day')
    on conflict (outlet_id) do update set aktif = true, deleted_at = null, diubah_at = now() - interval '1 day';
  insert into pos_perangkat(id, outlet_id, nama, status, diminta_oleh, akun_id, kredensial_at, mode)
    values (dev, o, 'Tablet Uji', 'aktif', tab, tab, now(), 'kasir');
  insert into matur_internal.pos_perangkat_rahasia(perangkat_id, hash) values (dev, encode(extensions.digest('rahasia-uji','sha256'),'hex'));
  -- tutup sesi kas lama outlet ini agar siapkan_langsung membuat kas harian tim
  update sesi_kas set ditutup_at = now() where outlet_id = o and ditutup_at is null;
  -- Extra Shot berulang + menu titipan + otorisasi diskon SPV
  for m in select id from menu where outlet_id is null and deleted_at is null limit 3 loop
    update varian set grup = 'Extra', nama = 'Extra Shot' where menu_id = m.id and nama = 'Extra Shot';
  end loop;
  update perusahaan set batas_diskon_persen = 10;
end $$;
-- buka kas + izin perangkat lewat fungsi asli (sebagai akun tablet)
select set_config('request.jwt.claims', json_build_object('sub', (select id from pengguna where email='tablet@uji.lokal'), 'role','authenticated')::text, false);
select left(pos_kas_internal.siapkan_langsung((select id from outlet order by nama limit 1), 'rahasia-uji', 'token-uji')::text, 120);
