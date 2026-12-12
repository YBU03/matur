-- Sementara (migrasi hosting 12 Des 2026): menyalin PIN_PEPPER dan VAPID_PRIVATE_KEY
-- dari environment Vercel ke Supabase Vault tanpa menampilkan nilainya.
-- Token sekali pakai (hash sha256) dibuat terpisah; fungsi & tabel dihapus setelah dipakai.
create table if not exists public.migrasi_rahasia_token (
  token_hash text primary key,
  dipakai_pada timestamptz,
  dibuat_pada timestamptz not null default now()
);
alter table public.migrasi_rahasia_token enable row level security;
revoke all on public.migrasi_rahasia_token from public, anon, authenticated;

create or replace function public.simpan_rahasia_migrasi(p_token text, p_pin_pepper text, p_vapid_private text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  v_id uuid;
begin
  update public.migrasi_rahasia_token
     set dipakai_pada = now()
   where token_hash = v_hash and dipakai_pada is null and dibuat_pada > now() - interval '6 hours';
  if not found then
    raise exception 'Token tidak berlaku' using errcode = '42501';
  end if;
  if coalesce(p_pin_pepper, '') = '' or coalesce(p_vapid_private, '') = '' then
    raise exception 'Nilai kosong';
  end if;

  select id into v_id from vault.secrets where name = 'pin_pepper';
  if v_id is null then
    perform vault.create_secret(p_pin_pepper, 'pin_pepper', 'PIN_PEPPER aplikasi (disalin dari Vercel 12 Des 2026)');
  else
    perform vault.update_secret(v_id, p_pin_pepper);
  end if;

  v_id := null;
  select id into v_id from vault.secrets where name = 'vapid_private_key';
  if v_id is null then
    perform vault.create_secret(p_vapid_private, 'vapid_private_key', 'VAPID_PRIVATE_KEY aplikasi (disalin dari Vercel 12 Des 2026)');
  else
    perform vault.update_secret(v_id, p_vapid_private);
  end if;
  return 'ok';
end;
$$;

revoke all on function public.simpan_rahasia_migrasi(text, text, text) from public;
grant execute on function public.simpan_rahasia_migrasi(text, text, text) to anon;
