-- Objek produksi yang dibuat di luar file supabase/migrations (diambil dari katalog produksi 30 Des 2026).
-- Dipakai HANYA untuk membangun ulang salinan lokal/sandbox agar sama dengan produksi. Jangan dijalankan ke produksi.
create table if not exists public.penjualan_manual (
  id uuid not null default gen_random_uuid() primary key,
  mode mode_data not null default 'asli'::mode_data,
  outlet_id uuid not null references public.outlet(id),
  tanggal date not null,
  kanal text not null check (kanal = any (array['tunai','non_tunai','gofood','grabfood','shopeefood','tiktok','ruma_app','tumbler','diskon'])),
  jenis text not null check (jenis = any (array['platform','koreksi'])),
  jumlah bigint not null,
  keterangan text,
  dibuat_oleh uuid default auth.uid() references public.pengguna(id),
  nama_pembuat text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  impor_id uuid
);
create index if not exists penjualan_manual_outlet on public.penjualan_manual (outlet_id, tanggal);
create index if not exists penjualan_manual_impor_idx on public.penjualan_manual (impor_id) where impor_id is not null;
alter table public.penjualan_manual enable row level security;

create table if not exists public.produk_keluar (
  id uuid not null default gen_random_uuid() primary key,
  mode mode_data not null default 'asli'::mode_data,
  outlet_id uuid not null references public.outlet(id),
  tanggal date not null default ((now() at time zone 'Asia/Jakarta'))::date,
  jenis text not null check (jenis = any (array['endorse','endorse_fee','sampel','promo','lainnya'])),
  penerima text,
  items jsonb not null,
  total_hpp bigint not null default 0,
  nilai_jual bigint not null default 0,
  catatan text,
  dibuat_oleh uuid default auth.uid() references public.pengguna(id),
  nama_pembuat text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.produk_keluar enable row level security;

alter table public.perusahaan add column if not exists rumus_hpp jsonb not null default '{"titipan": true, "kiriman_gudang": true}'::jsonb;

create table if not exists public.pos_perangkat (
  id uuid not null default gen_random_uuid() primary key,
  outlet_id uuid not null references public.outlet(id),
  nama text not null,
  status text not null default 'menunggu' check (status = any (array['menunggu','aktif','dicabut'])),
  diminta_oleh uuid not null references public.pengguna(id),
  disetujui_oleh uuid references public.pengguna(id),
  created_at timestamptz not null default now(),
  diubah_at timestamptz not null default now()
);
alter table public.pos_perangkat add column if not exists mode text not null default 'kasir' check (mode = any (array['kasir','antrean']));
alter table public.pos_perangkat add column if not exists akun_id uuid references public.pengguna(id);
alter table public.pos_perangkat add column if not exists login_pengguna_id uuid references public.pengguna(id);
alter table public.pos_perangkat add column if not exists login_at timestamptz;
alter table public.pos_perangkat add column if not exists terlihat_at timestamptz;
alter table public.pos_perangkat add column if not exists antrean_jumlah integer;
alter table public.pos_perangkat add column if not exists antrean_at timestamptz;
alter table public.pos_perangkat add column if not exists info_perangkat text;
alter table public.pos_perangkat add column if not exists kredensial_at timestamptz;
alter table public.pos_perangkat enable row level security;
