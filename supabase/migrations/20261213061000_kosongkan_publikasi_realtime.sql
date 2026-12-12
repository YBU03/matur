-- Setelah klien memakai Realtime Broadcast (20261213060000_realtime_broadcast.sql),
-- tabel tidak lagi perlu di publikasi supabase_realtime. Publikasi kosong menghentikan
-- polling WAL realtime.list_changes yang memakan ±55% CPU database.
do $$
declare
  t text;
begin
  for t in select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' loop
    execute format('alter publication supabase_realtime drop table public.%I', t);
  end loop;
end;
$$;
