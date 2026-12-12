-- Migrasi hosting: pg_cron push memanggil domain utama (berlaku di Vercel maupun Hostinger).
do $$
declare f regprocedure;
begin
  foreach f in array array['public.kirim_pengingat_shift()'::regprocedure, 'public.kirim_notif_stok()'::regprocedure] loop
    execute replace(pg_get_functiondef(f), 'https://matoer.vercel.app/api/push/kirim', 'https://www.matoer.id/api/push/kirim');
  end loop;
end $$;
