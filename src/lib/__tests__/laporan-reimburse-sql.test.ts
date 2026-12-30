import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, it } from "vitest";
let db: PGlite;
const report=randomUUID(),outlet=randomUUID(),owner=randomUUID();
const reimbursement=(extra={})=>({id:randomUUID(),tanggal:"2026-11-16",keperluan:"Isi gas",kategori:"Biaya Gas",jumlah:22000,penerima_key:"transfer:1",penerima_nama:"Mitra",sudah_tercatat:false,...extra});
const snapshot=(r:unknown[])=>({outlet_id:outlet,periode:"2026-11-01",reimburse:r,beban:[{nama:"Biaya Gas",jumlah:22000}],transfer:[{jumlah:24000,atas_nama:"Mitra"}]});
const validate=(d:unknown)=>db.query("select laporan_reimburse_internal.validasi($1::jsonb)",[JSON.stringify(d)]);
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function public.punya_peran(p text[]) returns boolean language sql stable as $$select coalesce(current_setting('app.role',true),'')=any(p)$$;
 create table public.laporan_bulanan(id uuid primary key default gen_random_uuid(),outlet_id uuid,periode date,beban jsonb,transfer jsonb,unique(outlet_id,periode));
 create table public.laporan_internal(outlet_id uuid,periode date,snapshot jsonb,isian jsonb,primary key(outlet_id,periode));
 create table public.laporan_bayar(laporan_id uuid,status text);
 create table public.log_aktivitas(pengguna_id uuid,aksi text,entitas text,entitas_id text,nilai_lama jsonb,nilai_baru jsonb);
 create function public.setujui_laporan_mitra(p_outlet uuid,p_periode date,p_versi timestamptz,p_ganti boolean default false) returns uuid language plpgsql as $$declare s jsonb;r uuid;begin
 select snapshot into s from public.laporan_internal where outlet_id=p_outlet and periode=p_periode;
 insert into public.laporan_bulanan select (jsonb_populate_record(null::public.laporan_bulanan,s||jsonb_build_object('id','${report}'))).*
 on conflict(outlet_id,periode) do update set beban=excluded.beban,transfer=excluded.transfer returning id into r;return r;end $$;
 `);
 await db.exec(readFileSync("supabase/migrations/20261205075115_laporan_reimburse_mitra.sql","utf8"));
 await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('app.role','finance',false)",[owner]);
},30000);
afterAll(async()=>{await db.close();});
it("validates money, month, coverage, recipient and row identity in the database",async()=>{
 await validate(snapshot([reimbursement()]));
 for (const rows of [[reimbursement({jumlah:1.5})],[reimbursement({tanggal:"2026-12-01"})],[reimbursement({penerima_key:"transfer:2"})],[reimbursement({jumlah:25000})]])
  await expect(validate(snapshot(rows))).rejects.toThrow();
 const row=reimbursement();await expect(validate(snapshot([row,row]))).rejects.toThrow(/berulang/);
});
it("draft and official report retain the same reimbursement when approved and revised",async()=>{
 const r=reimbursement();const d=snapshot([r]);
 await db.query("insert into laporan_internal values($1,'2026-11-01',$2,$3)",[outlet,JSON.stringify(d),JSON.stringify({reimburse:[r]})]);
 await db.query("select setujui_laporan_mitra($1,'2026-11-01',now(),false)",[outlet]);
 expect((await db.query<{reimburse:unknown[]}>('select reimburse from laporan_bulanan')).rows[0].reimburse).toEqual([r]);
 const revised={...r,keperluan:"Isi gas revisi"};
 await db.query('update laporan_internal set snapshot=$1,isian=$2',[JSON.stringify(snapshot([revised])),JSON.stringify({reimburse:[revised]})]);
 await db.query("select setujui_laporan_mitra($1,'2026-11-01',now(),true)",[outlet]);
 expect((await db.query<{reimburse:unknown[]}>('select reimburse from laporan_bulanan')).rows[0].reimburse).toEqual([revised]);
 expect((await db.query('select * from log_aktivitas')).rows.length).toBe(4);
});
it("blocks changes to paid reimbursements and unauthorized changes",async()=>{
 await db.query("insert into laporan_bayar values($1,'tercatat')",[report]);
 await expect(db.exec("update laporan_bulanan set reimburse='[]'")).rejects.toThrow(/pembayaran/);
 await db.exec("select set_config('app.role','mitra',false)");
 await expect(db.exec("update laporan_bulanan set reimburse='[]'")).rejects.toThrow(/Akunting/);
 await db.exec("select set_config('app.role','finance',false)");
});
it("legacy empty reimbursements stay compatible without a second expense or new payment",async()=>{
 await db.query("insert into laporan_bulanan(outlet_id,periode,beban,transfer) values($1,'2026-12-01','[]','[]')",[outlet]);
 const r=await db.query<{reimburse:unknown[]}>('select reimburse from laporan_bulanan where periode=\'2026-12-01\'');
 expect(r.rows[0].reimburse).toEqual([]);
 expect((await db.query('select * from laporan_bayar')).rows.length).toBe(1);
});
