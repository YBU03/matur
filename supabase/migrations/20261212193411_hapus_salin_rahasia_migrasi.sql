-- Penyalin rahasia sementara sudah dipakai (pin_pepper & vapid_private_key kini di Vault); hapus.
drop function if exists public.simpan_rahasia_migrasi(text, text, text);
drop table if exists public.migrasi_rahasia_token;
