/* eslint-disable @typescript-eslint/no-explicit-any -- JSON fixture response shape is asserted below. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, it, expect } from "vitest";
const db = new PGlite();
const uid = "a0000000-0000-4000-8000-000000000001",
  outlet = "a0000000-0000-4000-8000-000000000002",
  other = "a0000000-0000-4000-8000-000000000003",
  promo = "a0000000-0000-4000-8000-000000000004";
const migration = readFileSync(
  new URL(
    "../../../supabase/migrations/20261202015254_voucher_dan_analisis_penjualan.sql",
    import.meta.url,
  ),
  "utf8",
);
const query = async (sql: string, p: unknown[] = []) =>
  (await db.query<Record<string, any>>(sql, p)).rows;
const run = async (p: Record<string, unknown> = {}) =>
  (
    await query("select public.analisis_penjualan($1::jsonb) d", [
      JSON.stringify({
        dari: "2026-11-30",
        sampai: "2026-12-01",
        hari: [1, 2, 3, 4, 5],
        semua_jam: false,
        jam_mulai: "07:00",
        jam_selesai: "10:00",
        ...p,
      }),
    ])
  )[0].d as Record<string, any>;
beforeAll(async () => {
  await db.exec(`create role anon;create role authenticated;create schema auth;create schema promo_internal;create schema marketing_internal;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create table pengguna(id uuid,status text);create table penugasan(pengguna_id uuid,peran text,outlet_id uuid);
 create function public.punya_peran(text[]) returns boolean language sql stable as $$select exists(select 1 from public.penugasan where pengguna_id=auth.uid() and peran=any($1))$$;
 create table outlet(id uuid primary key,nama text,deleted_at timestamptz,tampil_dashboard_pos boolean default true);
 create table sinyal_dashboard(outlet_id uuid,revisi bigint);
 create table transaksi(id uuid primary key,created_at timestamptz,nomor int,outlet_id uuid,subtotal bigint,diskon bigint,total bigint,kanal text,sumber_penjualan jsonb,promo_snapshot jsonb,mode text default 'asli',status text default 'lunas');
 create table item_transaksi(id uuid default gen_random_uuid(),transaksi_id uuid,nama text,qty numeric);
 create function tgl_op(timestamptz) returns date language sql immutable as $$select ($1 at time zone 'Asia/Jakarta'-interval '3 hours')::date$$;
 create function awal_op(date) returns timestamptz language sql immutable as $$select ($1+time '03:00') at time zone 'Asia/Jakarta'$$;
 create table log_aktivitas(pengguna_id uuid,aksi text,entitas text,entitas_id text,nilai_lama jsonb,nilai_baru jsonb);
 create table promo_internal.promo(id uuid,nama text);create table promo_internal.pesanan(id uuid,promo_id uuid,pengguna_id uuid,outlet_id uuid,transaksi_id uuid,subtotal bigint,diskon bigint,status text);
 create function promo_internal.lepas(i uuid) returns void language sql security definer set search_path='' as $$update promo_internal.pesanan set status='lepas' where id=i and pengguna_id=auth.uid() and status='pesan'$$;
 grant usage on schema public,auth,promo_internal,marketing_internal to authenticated;
 insert into pengguna values('${uid}','aktif');insert into penugasan values('${uid}','marketing',null);
 insert into outlet(id,nama) values('${outlet}','UHB'),('${other}','Kominot');insert into sinyal_dashboard values('${outlet}',1),('${other}',2);
 select set_config('test.uid','${uid}',false);
 insert into transaksi(id,created_at,nomor,outlet_id,subtotal,diskon,total,kanal,promo_snapshot)
 select ('b0000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'2026-11-30 00:00Z'::timestamptz + (n-1)*interval '1 hour',n,'${outlet}',40000,5000,35000,'langsung',jsonb_build_object('id','${promo}','nama','Pulang Lagi','diskon',5000,'cakupan','transaksi') from generate_series(1,4) n;
 insert into item_transaksi(transaksi_id,nama,qty) select id,'Kopi',2 from transaksi;
 insert into transaksi(id,created_at,nomor,outlet_id,subtotal,diskon,total,kanal,sumber_penjualan) values(gen_random_uuid(),'2026-11-30 01:00Z',5,'${outlet}',80000,0,80000,'langsung','{"qty":4,"products":"4 Kopi"}');
 insert into transaksi(id,created_at,nomor,outlet_id,subtotal,diskon,total,kanal,status) values(gen_random_uuid(),'2026-11-30 01:00Z',6,'${outlet}',90000,0,90000,'langsung','void');`);
  await db.exec(migration);
}, 30000);
afterAll(() => db.close());
it("hour filter is half-open WIB, excludes imports and void; all-items voucher applies once", async () => {
  const d = await run();
  expect(d.jumlah).toBe(3);
  expect(d.tanpa_jam).toBe(1);
  expect(d.hari).toBe(2);
  expect(d.ringkasan).toMatchObject({
    kotor: 120000,
    diskon: 15000,
    bersih: 105000,
    qty: 6,
    promo_trx: 3,
  });
  expect(d.baris.every((r: any) => r.bersih === 35000)).toBe(true);
  const all = await run({ semua_jam: true });
  expect(all.jumlah).toBe(5);
  expect(all.ringkasan.qty).toBe(12);
  expect(all.ringkasan.bersih).toBe(220000);
  expect(JSON.stringify(d)).not.toMatch(/hpp|pelanggan|kasir|laba/);
});
it("validates role, outlet scope, days and revision; authenticated only", async () => {
  await expect(run({ hari: [] })).rejects.toThrow(/hari/);
  await expect(run({ sidik: "stale" })).rejects.toThrow(/Data berubah/);
  expect((await run({ promo })).jumlah).toBe(3);
  await db.exec(`update penugasan set outlet_id='${outlet}',peran='finance';`);
  await expect(run({ outlet: other })).rejects.toThrow(/Outlet/);
  await db.exec(`update penugasan set peran='kasir';`);
  await expect(run()).rejects.toThrow(/Tidak diizinkan/);
  await db.exec(`update penugasan set peran='marketing',outlet_id=null;`);
  const r = await query(
    "select has_function_privilege('anon','public.analisis_penjualan(jsonb)','execute') anon",
  );
  expect(r[0].anon).toBe(false);
});
it("release audit is append-only, owner-bound and records explicit cashier reason", async () => {
  await db.exec(
    `insert into promo_internal.pesanan values('${promo}','${promo}','${uid}','${outlet}',null,40000,5000,'pesan');`,
  );
  await query("select public.lepas_promo_tercatat($1,$2)", [
    promo,
    "kasir_melepas",
  ]);
  const logs = await query(
    "select nilai_baru from log_aktivitas order by ctid",
  );
  expect(logs.at(-1)?.nilai_baru).toMatchObject({
    status: "lepas",
    alasan: "kasir_melepas",
    diskon: 5000,
  });
  await query("select public.lepas_promo_tercatat($1,$2)", [
    promo,
    "kasir_melepas",
  ]);
  expect((await query("select * from log_aktivitas")).length).toBe(logs.length);
  await expect(
    query("select public.lepas_promo_tercatat($1,$2)", [promo, "arbitrary"]),
  ).rejects.toThrow(/Alasan/);
  await db.exec(`select set_config('test.uid','${other}',false);`);
  await query("select public.lepas_promo_tercatat($1,$2)", [
    promo,
    "kasir_melepas",
  ]);
  expect((await query("select * from log_aktivitas")).length).toBe(logs.length);
  await db.exec(`select set_config('test.uid','${uid}',false);`);
});
it("pages every row with stable order, unchanged snapshot revision and no silent truncation", async () => {
  await db.exec(
    `insert into transaksi(id,created_at,nomor,outlet_id,subtotal,diskon,total,kanal) select gen_random_uuid(),'2026-12-01 01:00Z',n,'${outlet}',10000,0,10000,'langsung' from generate_series(10,520)n;`,
  );
  const a = await run();
  const b = await run({ halaman: 1, sidik: a.sidik });
  expect(a.baris.length).toBe(500);
  expect(b.baris.length).toBe(14);
  expect(a.jumlah).toBe(514);
  expect(new Set([...a.baris, ...b.baris].map((r: any) => r.id)).size).toBe(
    514,
  );
  await db.exec("update sinyal_dashboard set revisi=revisi+1");
  await expect(run({ halaman: 1, sidik: a.sidik })).rejects.toThrow(
    /Data berubah/,
  );
});
