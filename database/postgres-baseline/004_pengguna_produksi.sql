-- Definisi PRODUKSI (dibaca read-only 31 Des 2026) untuk acuan uji pembanding di salinan lokal. Jangan dijalankan ke produksi.
CREATE OR REPLACE FUNCTION public.buat_pengguna(p_email text, p_password text, p_nama text, p_peran peran, p_outlet uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare uid uuid := gen_random_uuid();
begin
  if not (punya_peran('{owner}') or (pengelola_staf() and p_peran in ('kasir','barista')) or (punya_peran('{hrd}') and p_peran in ('kasir','barista','spv'))) then
    raise exception 'Tidak diizinkan membuat akun dengan peran ini';
  end if;
  if exists (select 1 from auth.users where email = lower(p_email)) then
    raise exception 'Email/kode sudah dipakai';
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', lower(p_email),
    crypt(p_password, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
    jsonb_build_object('nama', p_nama), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', lower(p_email)), 'email', now(), now(), now());
  insert into pengguna (id, nama, email) values (uid, p_nama, lower(p_email));
  insert into penugasan (pengguna_id, peran, outlet_id) values (uid, p_peran, p_outlet);
  return uid;
end $function$
;

CREATE OR REPLACE FUNCTION public.daftar_akun(p_nama text, p_email text, p_hp text, p_password text, p_permintaan jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare uid uuid := gen_random_uuid(); v_email text := lower(trim(p_email)); v_owner boolean;
begin
  if length(trim(coalesce(p_nama, ''))) < 2 or length(p_nama) > 100 then raise exception 'Nama wajib diisi'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 or v_email like '%@pin.matur.id' then
    raise exception 'Format email tidak valid';
  end if;
  if length(coalesce(p_password, '')) < 8 or length(p_password) > 72 then raise exception 'Password minimal 8 karakter'; end if;
  perform pg_advisory_xact_lock(hashtext('daftar_akun'));
  if exists (select 1 from auth.users where email = v_email) then raise exception 'Email sudah terdaftar'; end if;
  v_owner := not exists (select 1 from penugasan t join pengguna u on u.id = t.pengguna_id where t.peran = 'owner' and u.status = 'aktif');

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', v_email,
    crypt(p_password, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
    jsonb_build_object('nama', trim(p_nama)), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, jsonb_build_object('sub', uid::text, 'email', v_email), 'email', now(), now(), now());
  insert into pengguna (id, nama, email, no_hp, status, permintaan)
  values (uid, trim(p_nama), v_email, nullif(left(trim(coalesce(p_hp, '')), 20), ''),
          case when v_owner then 'aktif' else 'menunggu' end,
          jsonb_strip_nulls(jsonb_build_object('catatan', left(p_permintaan->>'catatan', 300),
            'jenis', case when p_permintaan->>'jenis' = 'staf_outlet' then 'staf_outlet' end)));
  if v_owner then
    insert into penugasan (pengguna_id, peran, outlet_id) values (uid, 'owner', null), (uid, 'admin_pusat', null);
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.masuk_pos_outlet(p_username text, p_sandi text, p_rahasia text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  uid uuid; h text; v_nama text; outlets jsonb; o uuid; v_outlet text; dev pos_perangkat; akun uuid; v_email text;
  cred matur_internal.pos_outlet_akses;
  hash_dev text := encode(digest(coalesce(p_rahasia,''),'sha256'),'hex');
begin
  if length(coalesce(p_rahasia,'')) < 40 or length(coalesce(p_password,'')) < 24 then return jsonb_build_object('error','Identitas perangkat tidak valid'); end if;
  if (select count(*) from matur_internal.pos_login_gagal where at>now()-interval '15 minutes' and username=lower(trim(coalesce(p_username,''))))>=8 then
    return jsonb_build_object('error','Terlalu banyak percobaan. Coba lagi 15 menit lagi.');end if;
  select * into cred from matur_internal.pos_outlet_akses where username=lower(trim(p_username)) and aktif and deleted_at is null for update;
  if cred.outlet_id is null or coalesce(p_sandi,'')='' or octet_length(p_sandi)>72 or crypt(p_sandi,cred.password_hash)<>cred.password_hash then
    insert into matur_internal.pos_login_gagal(username) values(left(lower(trim(coalesce(p_username,''))),100));
    return jsonb_build_object('error','Username atau password outlet salah, atau akses belum aktif.');end if;
  o:=cred.outlet_id;uid:=cred.admin_id;
  if not exists(select 1 from outlet where id=o and deleted_at is null) then return jsonb_build_object('error','Outlet tidak aktif');end if;
  select nama into v_outlet from outlet where id = o;

  -- perangkat yang sama (cookie) dipakai ulang; berpindah outlet hanya bila staf bertugas di outlet baru
  select d.* into dev from pos_perangkat d join matur_internal.pos_perangkat_rahasia r on r.perangkat_id = d.id where r.hash = hash_dev;
  if dev.id is not null and dev.status = 'dicabut' then
    return jsonb_build_object('error','Tablet ini dicabut aksesnya oleh admin. Hubungi HRD/Admin Gudang.');
  end if;
  if dev.id is not null and dev.akun_id is not null then
    akun := dev.akun_id;
    if dev.outlet_id <> o then

      update pos_perangkat set outlet_id = o, diubah_at = now() where id = dev.id;
      update penugasan set outlet_id = o where pengguna_id = akun and peran = 'tablet';
    end if;
    update pos_perangkat set status = 'aktif', diubah_at = now() where id = dev.id;
    update pengguna set status = 'aktif' where id = akun;
  else

    akun := gen_random_uuid();
    v_email := 'tablet-' || substr(replace(akun::text,'-',''),1,12) || '@tablet.matur.id';
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', akun, 'authenticated', 'authenticated', v_email,
      crypt(p_password, gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('nama', 'Tablet ' || v_outlet), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), akun, akun::text, jsonb_build_object('sub', akun::text, 'email', v_email), 'email', now(), now(), now());
    insert into pengguna (id, nama, email, status, akun_tablet) values (akun, 'Tablet ' || v_outlet, v_email, 'aktif', true);
    insert into penugasan (pengguna_id, peran, outlet_id) values (akun, 'tablet', o);
    if dev.id is null then
      insert into pos_perangkat (outlet_id, nama, status, diminta_oleh, disetujui_oleh, mode, akun_id)
        values (o, 'Tablet ' || v_outlet, 'aktif', uid, uid, 'kasir', akun) returning * into dev;
      insert into matur_internal.pos_perangkat_rahasia values (dev.id, hash_dev);
    else
      update pos_perangkat set outlet_id = o, akun_id = akun, status = 'aktif', diubah_at = now() where id = dev.id;
    end if;
  end if;
  select email into v_email from pengguna where id = akun;
  update pos_perangkat set login_at=now(),login_pengguna_id=null,kredensial_at=cred.diubah_at where id=dev.id;
  update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() where id = akun;
  insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_baru)
    values (akun, 'masuk_pos_outlet', 'pos_perangkat', dev.id::text, jsonb_build_object('outlet', v_outlet));
  if cred.password_secret_id is null then perform matur_internal.simpan_sandi_pos(o,p_sandi);end if;
  return jsonb_build_object('email', v_email, 'outlet_id', o, 'outlet', v_outlet, 'nama', v_outlet);
end $function$
;
