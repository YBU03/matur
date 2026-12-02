import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

it("six periods preserve exact values, visibility, authorization and operating-day boundaries", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema matur_internal;
 create type mode_data as enum('asli','simulasi');
 create table outlet(id uuid primary key,nama text,jam_operasional text,tampil_dashboard_pos boolean);
 create table transaksi(id uuid,outlet_id uuid,total numeric,status text,mode mode_data,created_at timestamptz,hpp_teoritis numeric,diskon numeric,kanal text,sumber_penjualan jsonb);
 create table item_transaksi(transaksi_id uuid,menu_id uuid,qty numeric,harga numeric);
 create table menu(id uuid,nama text,kategori_id uuid); create table kategori_menu(id uuid,nama text);
 create table sesi_kas(ditutup_at timestamptz,mode mode_data,outlet_id uuid);
 create function public.jam_tutup_buku() returns interval language sql as $$select interval '3 hours'$$;
 create function public.tgl_op(t timestamptz) returns date language sql as $$select ((t at time zone 'Asia/Jakarta')-interval '3 hours')::date$$;
 create function public.awal_op(d date) returns timestamptz language sql as $$select (d+interval '3 hours') at time zone 'Asia/Jakarta'$$;
 create function matur_internal.outlet_pantau() returns setof uuid language sql as $$select id from outlet where nama<>'terlarang' and current_setting('test.allowed',true)<>'no'$$;
 insert into outlet values('00000000-0000-0000-0000-000000000001','A','07-22',true),('00000000-0000-0000-0000-000000000002','B',null,true),('00000000-0000-0000-0000-000000000003','demo',null,false),('00000000-0000-0000-0000-000000000004','terlarang',null,true);
 set test.allowed='yes';
 insert into transaksi select md5(i::text||o.id::text)::uuid,o.id,12345.6789+i,'lunas','asli',public.awal_op(public.tgl_op(now())-i)+interval '1 hour',12.34,5,'langsung',case when i%2=0 then '{"qty":2}'::jsonb end from generate_series(0,200) i cross join outlet o;
 insert into transaksi values(null,'00000000-0000-0000-0000-000000000001',900000,'void','asli',now(),0,0,'langsung',null),(null,'00000000-0000-0000-0000-000000000001',900000,'lunas','simulasi',now(),0,0,'langsung',null),
 (null,'00000000-0000-0000-0000-000000000001',10.01,'lunas','asli',public.awal_op(public.tgl_op(now()))-interval '1 microsecond',0,0,'langsung',null),
 (null,'00000000-0000-0000-0000-000000000001',20.02,'lunas','asli',public.awal_op(public.tgl_op(now())),0,0,'langsung',null);`);
    const old = readFileSync(
      "src/lib/__tests__/fixtures/pantau_pos_periode-sebelum-optimasi.sql",
      "utf8",
    ).replaceAll("public.pantau_pos_periode", "public.pantau_pos_periode_lama");
    const ring = readFileSync(
      "src/lib/__tests__/fixtures/ringkasan_penjualan-sebelum-optimasi.sql",
      "utf8",
    ).replaceAll(
      "public.ringkasan_penjualan",
      "public.ringkasan_penjualan_lama",
    );
    await db.exec(
      old +
        ";" +
        ring +
        ";" +
        readFileSync(
          "supabase/migrations/20261202012555_optimasi_dashboard_query.sql",
          "utf8",
        ),
    );
    for (const outlet of [
      "null",
      "'00000000-0000-0000-0000-000000000001'",
      "'00000000-0000-0000-0000-000000000003'",
    ]) {
      expect(
        (
          await db.query<{ same: boolean }>(
            `select public.pantau_pos_periode(${outlet})=public.pantau_pos_periode_lama(${outlet}) same`,
          )
        ).rows[0].same,
      ).toBe(true);
      expect(
        (
          await db.query<{ same: boolean }>(
            `select public.ringkasan_penjualan(${outlet},current_date-200,current_date)=public.ringkasan_penjualan_lama(${outlet},current_date-200,current_date) same`,
          )
        ).rows[0].same,
      ).toBe(true);
    }
    await expect(
      db.query(
        "select public.pantau_pos_periode('00000000-0000-0000-0000-000000000004')",
      ),
    ).rejects.toThrow("Outlet tidak diizinkan");
    await db.exec("set test.allowed='no'");
    await expect(
      db.query("select public.pantau_pos_periode(null)"),
    ).rejects.toThrow("Tidak diizinkan");
  } finally {
    await db.close();
  }
});
