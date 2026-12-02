import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
const outlet = "00000000-0000-0000-0000-000000000001";
it("paged details match legacy financial/item/payment rows, retain all stock movements, enforce scope and reject stale pages", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create type mode_data as enum('asli','simulasi');create schema matur_internal;
 create function public.awal_op(d date) returns timestamptz language sql as $$select (d+interval '3 hours') at time zone 'Asia/Jakarta'$$;
 create function public.tgl_op(t timestamptz) returns date language sql as $$select ((t at time zone 'Asia/Jakarta')-interval '3 hours')::date$$;
 create function public.jam_tutup_buku() returns interval language sql as $$select interval '3 hours'$$;
 create function public.punya_peran(text[]) returns boolean language sql as $$select current_setting('test.allowed',true)='yes'$$;
 create function public.boleh_outlet(uuid) returns boolean language sql as $$select current_setting('test.allowed',true)='yes'$$;
 create function public.peran_di_outlet(uuid,text[]) returns boolean language sql as $$select false$$;
 create table sinyal_dashboard(outlet_id uuid,revisi bigint,gudang_revisi bigint default 0);
 create table outlet(id uuid primary key,nama text,tampil_dashboard_pos boolean,jam_operasional text);
 create table transaksi(id uuid primary key,outlet_id uuid,created_at timestamptz,nomor int,mode mode_data,status text,kanal text,tipe text,pelanggan text,sesi_kas_id uuid,
 sumber_penjualan jsonb,subtotal numeric,diskon numeric,total numeric,hpp_teoritis numeric,dihapus_alasan text,dihapus_at timestamptz,void_alasan text,void_nama text,void_oleh uuid,void_kategori text,void_at timestamptz);
 create table sesi_kas(id uuid primary key,nama_kasir text,ditutup_at timestamptz,mode mode_data,outlet_id uuid);
 create table item_transaksi(transaksi_id uuid,menu_id uuid,qty numeric,harga numeric,nama text);
 create table menu(id uuid primary key,nama text,kategori_id uuid);
 create table kategori_menu(id uuid primary key,nama text);
 create table pembayaran(transaksi_id uuid,nominal numeric,metode text);
 create table pengguna(id uuid primary key,nama text);
 create table bahan(id uuid primary key,nama text,satuan_pakai text);
 create table mutasi_stok(id uuid primary key,bahan_id uuid,mode mode_data,outlet_id uuid,created_at timestamptz,jenis text,jumlah numeric,keterangan text,dibuat_oleh uuid);
 create role authenticated;create role anon;
 insert into outlet values('${outlet}','Kominot',true,null);insert into sinyal_dashboard(outlet_id,revisi) values('${outlet}',1);
 insert into sesi_kas(id,nama_kasir) values('${outlet}','Kasir');
 insert into menu values('${outlet}','KSK',null);
 insert into transaksi(id,outlet_id,created_at,nomor,mode,status,kanal,tipe,pelanggan,sesi_kas_id,subtotal,diskon,total,hpp_teoritis,sumber_penjualan)
 select md5(i::text)::uuid,'${outlet}',public.awal_op('2026-11-19')+i*interval '1 second',i,'asli',case when i%5=0 then 'dihapus' when i%7=0 then 'void' else 'lunas' end,'langsung','dine_in','Tamu','${outlet}',48000.25,5000,43000.25,17000.11,
 case when i%3=0 then '{"qty":3,"products":"Impor kopi","method":"qris","pajak":0}'::jsonb end from generate_series(1,203) i;
 insert into item_transaksi select id,'${outlet}',2,24000.125,'KSK' from transaksi;
 insert into pembayaran select id,total,'qris' from transaksi where status='lunas';
 insert into bahan values('${outlet}','Susu','ml');
 insert into mutasi_stok select md5(i::text)::uuid,'${outlet}','asli','${outlet}',public.awal_op('2026-11-19')+i*interval '1 second','pemakaian',-0.7,'Resep',null from generate_series(1,5101) i;
 set test.allowed='yes';`);
    const lama = readFileSync(
      "src/lib/__tests__/fixtures/laporan_operasional-sebelum-optimasi.sql",
      "utf8",
    ).replaceAll(
      "public.laporan_operasional",
      "public.laporan_operasional_lama",
    );
    await db.exec(
      lama +
        ";" +
        readFileSync(
          "supabase/migrations/20261202012555_optimasi_dashboard_query.sql",
          "utf8",
        ) +
        ";" +
        readFileSync(
          "supabase/migrations/20261202012605_laporan_rincian_bertahap.sql",
          "utf8",
        ),
    );
    type Page = {
      rows: Record<string, unknown>[];
      total: number;
      sidik: string;
    };
    const page = async (
      jenis: string,
      offset: number,
      limit = 100,
      sidik: string | null = null,
    ) =>
      (
        await db.query<{ r: Page }>(
          `select public.laporan_rincian_halaman($1,$2,'2026-11-19','2026-11-19','asli',null,$3,$4,$5) r`,
          [jenis, outlet, offset, limit, sidik],
        )
      ).rows[0].r;
    const a = await page("transaksi", 0);
    expect(a.total).toBe(203);
    expect(a.rows).toHaveLength(100);
    const b = await page("transaksi", 100, 500, a.sidik);
    const old = (
      await db.query<{ r: Record<string, unknown>[] }>(
        `select public.laporan_operasional_lama('transaksi','${outlet}','2026-11-19','2026-11-19') r`,
      )
    ).rows[0].r;
    expect([...a.rows, ...b.rows]).toEqual(old);
    expect(
      (
        await db.query<{ same: boolean }>(
          `select public.laporan_operasional('harian','${outlet}','2026-11-18','2026-11-20')=public.laporan_operasional_lama('harian','${outlet}','2026-11-18','2026-11-20') same`,
        )
      ).rows[0].same,
    ).toBe(true);
    const movements: Record<string, unknown>[] = [];
    for (let i = 0; i < 5101; i += 500) {
      const p = await page("mutasi_barang", i, 500, a.sidik);
      expect(p.total).toBe(5101);
      movements.push(...p.rows);
    }
    expect(movements).toHaveLength(5101);
    expect(movements[0].keluar).toBe(0.7);
    await db.exec("update sinyal_dashboard set revisi=2");
    await expect(page("transaksi", 100, 100, a.sidik)).rejects.toThrow(
      "Data berubah",
    );
    await expect(page("transaksi", 0, 501)).rejects.toThrow(
      "Halaman tidak valid",
    );
    await db.exec("set test.allowed='no'");
    await expect(page("transaksi", 0)).rejects.toThrow("Tidak diizinkan");
  } finally {
    await db.close();
  }
});
