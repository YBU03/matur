-- Pengguna uji SINTETIS untuk semua peran (uji kesetaraan akses M1). Password semua: sandbox-lokal-123.
create or replace function pg_temp.akun(p_email text, p_nama text, p_status text default 'aktif') returns uuid language plpgsql as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p_email, extensions.crypt('sandbox-lokal-123', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', jsonb_build_object('nama', p_nama), now(), now(), '', '', '', '');
  insert into public.pengguna (id, nama, email, status) values (uid, p_nama, p_email, p_status)
    on conflict (id) do update set status = excluded.status, nama = excluded.nama;
  return uid;
end $$;
do $$
declare o1 uuid; o2 uuid; ar uuid;
begin
  select id into o1 from outlet order by nama limit 1;
  select id into o2 from outlet order by nama desc limit 1;
  insert into area(nama) values ('Area Uji') returning id into ar;
  update outlet set area_id = ar where id = o2;
  insert into penugasan(pengguna_id, peran) values (pg_temp.akun('adminpusat@uji.lokal','Admin Pusat Uji'), 'admin_pusat');
  insert into penugasan(pengguna_id, peran, area_id) values (pg_temp.akun('manajer@uji.lokal','Manajer Area Uji'), 'manajer_area', ar);
  insert into penugasan(pengguna_id, peran) values (pg_temp.akun('marketing@uji.lokal','Marketing Uji'), 'marketing');
  insert into penugasan(pengguna_id, peran) values (pg_temp.akun('pemantau@uji.lokal','Pemantau Uji'), 'pemantau_pos');
  insert into penugasan(pengguna_id, peran, outlet_id) values (pg_temp.akun('tablet@uji.lokal','Tablet Uji'), 'tablet', o1);
  insert into penugasan(pengguna_id, peran, outlet_id) values (pg_temp.akun('kasir2@uji.lokal','Kasir Outlet 2'), 'kasir', o2);
  insert into penugasan(pengguna_id, peran, outlet_id) values (pg_temp.akun('nonaktif@uji.lokal','Kasir Nonaktif','nonaktif'), 'kasir', o1);
  insert into penugasan(pengguna_id, peran, outlet_id) values (pg_temp.akun('mitra2@uji.lokal','Mitra Outlet 2'), 'mitra', o2);
  perform pg_temp.akun('menunggu@uji.lokal','Pendaftar Menunggu','menunggu');
  update laporan_bulanan set mitra_disetujui = true, mitra_buka_at = now() - interval '1 day' where outlet_id = o2;
end $$;
