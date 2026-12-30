-- Realtime Broadcast pengganti postgres_changes (13 Des 2026).
-- postgres_changes membuat layanan Realtime terus mem-polling WAL (realtime.list_changes),
-- ±55% CPU database. Sekarang trigger per pernyataan mengirim pesan kosong "ubah" ke topik privat
-- lewat realtime.send; klien (src/lib/siaran.ts) lalu memuat ulang data seperti sebelumnya.
-- Topik: t:<tabel>, t:<tabel>:outlet:<outlet_id>, t:<tabel>:pengguna:<pengguna_id>, t:pengguna:id:<id>.
-- Tabel yang dipasang sama dengan isi publikasi supabase_realtime sebelumnya, sehingga perilaku tetap.
-- Publikasi dikosongkan pada migrasi terpisah setelah klien baru terpasang.

create or replace function public.siar_perubahan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  baris jsonb;
  topik text;
  sudah text;
begin
  begin
    if tg_op = 'INSERT' then
      select jsonb_agg(to_jsonb(b)) into baris from baru b;
    elsif tg_op = 'UPDATE' then
      select jsonb_agg(x) into baris from (
        select to_jsonb(b) x from baru b union all select to_jsonb(l) from lama l
      ) s;
    else
      select jsonb_agg(to_jsonb(l)) into baris from lama l;
    end if;
    if baris is null then
      return null;
    end if;
    sudah := coalesce(current_setting('matoer.siar_terkirim', true), '');
    for topik in
      select distinct x from (
        select 't:' || tg_table_name x
        union all
        select 't:' || tg_table_name || ':outlet:' || (e->>'outlet_id')
          from jsonb_array_elements(baris) e where e->>'outlet_id' is not null
        union all
        select 't:' || tg_table_name || ':pengguna:' || (e->>'pengguna_id')
          from jsonb_array_elements(baris) e where e->>'pengguna_id' is not null
        union all
        select 't:pengguna:id:' || (e->>'id')
          from jsonb_array_elements(baris) e where tg_table_name = 'pengguna' and e->>'id' is not null
      ) s
    loop
      -- Satu pesan per topik per transaksi cukup: pesan baru terkirim setelah commit.
      continue when position('|' || topik || '|' in sudah) > 0;
      perform realtime.send('{}'::jsonb, 'ubah', topik, true);
      sudah := sudah || '|' || topik || '|';
    end loop;
    perform set_config('matoer.siar_terkirim', sudah, true);
  exception when others then
    -- Siaran hanya pemicu muat ulang; penulisan data tidak boleh gagal karenanya.
    null;
  end;
  return null;
end;
$$;

revoke all on function public.siar_perubahan() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'pengguna','penugasan','stok','absensi','pengajuan_izin','tukar_shift',
    'titipan_masuk','notifikasi','sinyal_antrean_pos','sinyal_dashboard'
  ] loop
    execute format('drop trigger if exists siar_tambah on public.%I', t);
    execute format('drop trigger if exists siar_ubah on public.%I', t);
    execute format('drop trigger if exists siar_hapus on public.%I', t);
    execute format('create trigger siar_tambah after insert on public.%I referencing new table as baru for each statement execute function public.siar_perubahan()', t);
    execute format('create trigger siar_ubah after update on public.%I referencing new table as baru old table as lama for each statement execute function public.siar_perubahan()', t);
    execute format('create trigger siar_hapus after delete on public.%I referencing old table as lama for each statement execute function public.siar_perubahan()', t);
  end loop;
end;
$$;

-- Hanya pengguna masuk yang boleh mendengar topik t:*; notifikasi hanya topik milik sendiri.
-- Tidak ada kebijakan INSERT: klien tidak dapat mengirim siaran.
drop policy if exists "dengar siaran matoer" on realtime.messages;
create policy "dengar siaran matoer" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() like 't:%'
    and (
      realtime.topic() not like 't:notifikasi%'
      or realtime.topic() = 't:notifikasi:pengguna:' || (select auth.uid())::text
    )
  );
