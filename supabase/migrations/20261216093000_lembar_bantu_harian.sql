-- Lembar bantu Catatan Harian (Mode Spreadsheet): teks rumus yang diketik user dan kolom bantu bebas per outlet per bulan.
-- TERPISAH dari angka resmi: angka penjualan tetap tersimpan lewat koreksi delta (penjualan_manual), tabel ini hanya
-- menyimpan rumus (agar terlihat lagi) dan isi kolom bantu (catatan/hitungan pribadi) yang tidak masuk laporan.
create table if not exists public.lembar_bantu_harian (
  outlet_id uuid not null references public.outlet(id),
  bulan text not null check (bulan ~ '^\d{4}-\d{2}$'),
  kolom jsonb not null default '[]'::jsonb check (jsonb_typeof(kolom) = 'array'),
  isi jsonb not null default '{}'::jsonb check (jsonb_typeof(isi) = 'object'),
  rumus jsonb not null default '{}'::jsonb check (jsonb_typeof(rumus) = 'object'),
  versi int not null default 1,
  updated_by uuid references public.pengguna(id),
  updated_at timestamptz not null default now(),
  primary key (outlet_id, bulan)
);
alter table public.lembar_bantu_harian enable row level security;
drop policy if exists lembar_bantu_baca on public.lembar_bantu_harian;
create policy lembar_bantu_baca on public.lembar_bantu_harian for select to authenticated using (public.boleh_outlet(outlet_id));
revoke all on public.lembar_bantu_harian from anon, authenticated;
grant select on public.lembar_bantu_harian to authenticated;

create or replace function public.simpan_lembar_bantu(p_outlet uuid, p_bulan text, p_kolom jsonb, p_isi jsonb, p_rumus jsonb, p_versi int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r lembar_bantu_harian; v int;
begin
  if auth.uid() is null or not boleh_outlet(p_outlet) or not punya_peran('{owner,admin_pusat,finance,spv}') then raise exception 'Anda tidak punya akses mengubah Catatan Harian outlet ini'; end if;
  if p_bulan !~ '^\d{4}-\d{2}$' then raise exception 'Bulan tidak valid'; end if;
  if jsonb_typeof(coalesce(p_kolom, '[]')) <> 'array' or jsonb_array_length(coalesce(p_kolom, '[]')) > 8 then raise exception 'Kolom bantu maksimal 8'; end if;
  if jsonb_typeof(coalesce(p_isi, '{}')) <> 'object' or jsonb_typeof(coalesce(p_rumus, '{}')) <> 'object' then raise exception 'Isi tidak valid'; end if;
  if length(coalesce(p_kolom, '[]')::text) + length(coalesce(p_isi, '{}')::text) + length(coalesce(p_rumus, '{}')::text) > 200000 then raise exception 'Isi lembar terlalu besar'; end if;
  select * into r from lembar_bantu_harian where outlet_id = p_outlet and bulan = p_bulan for update;
  if r.outlet_id is not null and r.versi <> coalesce(p_versi, 0) then
    raise exception 'Lembar sudah diubah orang lain. Muat ulang halaman lalu ulangi.';
  end if;
  insert into lembar_bantu_harian as l (outlet_id, bulan, kolom, isi, rumus, versi, updated_by, updated_at)
  values (p_outlet, p_bulan, coalesce(p_kolom, '[]'), coalesce(p_isi, '{}'), coalesce(p_rumus, '{}'), 1, auth.uid(), now())
  on conflict (outlet_id, bulan) do update set kolom = excluded.kolom, isi = excluded.isi, rumus = excluded.rumus,
    versi = l.versi + 1, updated_by = auth.uid(), updated_at = now()
  returning versi into v;
  insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru)
  values (auth.uid(), 'simpan_lembar_bantu', 'lembar_bantu_harian', p_outlet::text || ':' || p_bulan,
          case when r.outlet_id is null then null else jsonb_build_object('kolom', r.kolom, 'isi', r.isi, 'rumus', r.rumus, 'versi', r.versi) end,
          jsonb_build_object('kolom', p_kolom, 'isi', p_isi, 'rumus', p_rumus, 'versi', v));
  return jsonb_build_object('ok', 'Lembar bantu tersimpan.', 'versi', v);
end $$;
revoke all on function public.simpan_lembar_bantu(uuid, text, jsonb, jsonb, jsonb, int) from public, anon;
grant execute on function public.simpan_lembar_bantu(uuid, text, jsonb, jsonb, jsonb, int) to authenticated;
