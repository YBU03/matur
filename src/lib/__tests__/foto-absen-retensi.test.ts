import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, it, expect } from "vitest";
const db = new PGlite();
const uid = "f1000000-0000-4000-8000-000000000001";
beforeAll(async () => {
  await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema matur_internal;create schema auth;create schema extensions;create schema vault;create schema storage;create schema net;create schema cron;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role',current_setting('test.jwt',true))$$;
 create function public.punya_peran(text) returns boolean language sql stable as $$select current_setting('test.role',true) in ('owner','admin_pusat')$$;
 create function extensions.gen_random_bytes(n integer) returns bytea language sql as $$select decode(repeat('ab',n),'hex')$$;
 create table vault.secrets(name text,decrypted_secret text);create view vault.decrypted_secrets as select * from vault.secrets;
 create function vault.create_secret(s text,n text) returns integer language plpgsql as $$begin insert into vault.secrets values(n,s);return 1;end$$;
 create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$select 1::bigint$$;
 create table cron.job(jobname text,schedule text,command text);
 create function cron.schedule(n text,s text,c text) returns integer language plpgsql as $$begin insert into cron.job values(n,s,c);return 1;end$$;
 create table storage.objects(bucket_id text,name text,created_at timestamptz,metadata jsonb);alter table storage.objects enable row level security;
 create table public.absensi(id uuid,outlet_id uuid,pengguna_id uuid,masuk_foto text,pulang_foto text);
 create table public.pengguna(id uuid,nama text);create table public.outlet(id uuid,nama text);
 create table public.log_aktivitas(id bigint generated always as identity,pengguna_id uuid,aksi text,entitas text,entitas_id text,nilai_baru jsonb,waktu timestamptz default now());
 grant usage on schema public,auth,storage to authenticated,anon,service_role;grant select,delete on storage.objects to authenticated;
 `);
  await db.exec(
    readFileSync(
      "supabase/migrations/20261201063236_retensi_foto_absen.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261201064432_retensi_foto_absen_izin_tercatat.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261202070515_pilihan_retensi_foto_absen.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261204024957_fix_manual_attendance_photo_delete.sql",
      "utf8",
    ),
  );
  await db.exec(
    "create trigger jaga_foto_absensi before delete on storage.objects for each row execute function matur_internal.jaga_foto_absensi()",
  );
  await db.exec(
    `insert into storage.objects values('absensi','old',now()-interval '31 days','{"size":100}'),('absensi','new',now()-interval '1 day','{"size":200}'),('nota','other',now()-interval '90 days','{"size":300}');insert into absensi values(gen_random_uuid(),gen_random_uuid(),'${uid}','old','new');`,
  );
});
afterAll(() => db.close());
async function identity(role: string, jwt = "authenticated") {
  await db.query(
    "select set_config('test.uid',$1,false),set_config('test.role',$2,false),set_config('test.jwt',$3,false)",
    [jwt === "service_role" ? "" : uid, role, jwt],
  );
}
it("only Owner/Admin can prepare early deletion and listing does not delete files or attendance", async () => {
  await identity("finance");
  await expect(
    db.query(
      "select public.daftar_foto_absen_hapus(current_date-60,current_date)",
    ),
  ).rejects.toThrow("Tidak diizinkan");
  await identity("admin_pusat");
  const q = await db.query<{ x: { jumlah: number; files: unknown[] } }>(
    "select public.daftar_foto_absen_hapus(current_date-60,current_date) x",
  );
  expect(q.rows[0].x.jumlah).toBe(2);
  const prep = await db.query<{ x: { id: string; files: { path: string }[] } }>(
    "select public.foto_absen_siapkan_hapus(array['new','other'],false) x",
  );
  expect(prep.rows[0].x.files.map((f) => f.path)).toEqual(["new"]);
  expect(
    (
      await db.query<{ n: number }>(
        "select count(*)::int n from storage.objects",
      )
    ).rows[0].n,
  ).toBe(3);
  await db.query("select public.foto_absen_selesaikan_hapus($1,false)", [
    prep.rows[0].x.id,
  ]);
  expect(
    (await db.query<{ n: number }>("select count(*)::int n from absensi"))
      .rows[0].n,
  ).toBe(1);
});
it("automatic cleanup requires both service role and secret and only selects expired attendance photos", async () => {
  await identity("owner");
  await expect(
    db.query("select public.antrean_foto_absen_bersih(repeat('ab',32))"),
  ).rejects.toThrow("Tidak diizinkan");
  await identity("", "service_role");
  await expect(
    db.query("select public.antrean_foto_absen_bersih(repeat('cd',32))"),
  ).rejects.toThrow("Tidak diizinkan");
  const q = await db.query<{ x: string[] }>(
    "select public.antrean_foto_absen_bersih(repeat('ab',32)) x",
  );
  expect(q.rows[0].x).toEqual(["old"]);
  const p = await db.query<{ x: { files: { path: string }[] } }>(
    "select public.foto_absen_siapkan_hapus(array['old','new','other'],true,repeat('ab',32)) x",
  );
  expect(p.rows[0].x.files.map((f) => f.path)).toEqual(["old"]);
});
it("storage delete policy permits Admin, denies ordinary staff and never permits other buckets", async () => {
  await identity("finance");
  await db.exec("set role authenticated");
  expect(
    (await db.query("delete from storage.objects returning name")).rows,
  ).toHaveLength(0);
  await db.exec("reset role");
  await identity("owner");
  await expect(
    db.query("delete from storage.objects where name='old'"),
  ).rejects.toThrow("pembersihan yang tercatat");
  await db.query("select public.foto_absen_siapkan_hapus(array['new'],false)");
  await db.exec("set role authenticated");
  const deleted = await db.query<{ name: string }>(
    "delete from storage.objects where name='new' returning name",
  );
  expect(deleted.rows.map((r) => r.name)).toEqual(["new"]);
  expect(
    (
      await db.query(
        "delete from storage.objects where bucket_id='nota' returning name",
      )
    ).rows,
  ).toHaveLength(0);
  await db.exec("reset role");
});
it("allows the trusted worker to delete only a manually audited Admin selection", async () => {
  await db.exec(
    "insert into storage.objects values('absensi','manual',now(),'{}'); update absensi set pulang_foto='manual' where masuk_foto='old'",
  );
  await identity("owner");
  const prep = await db.query<{ x: { id: string; files: { path: string }[] } }>(
    "select public.foto_absen_siapkan_hapus(array['manual'],false) x",
  );
  const job = prep.rows[0].x;
  expect(job.files.map((f) => f.path)).toEqual(["manual"]);
  await identity("", "service_role");
  const deleted = await db.query<{ name: string }>(
    "delete from storage.objects where bucket_id='absensi' and name='manual' returning name",
  );
  expect(deleted.rows.map((r) => r.name)).toEqual(["manual"]);
  await identity("owner");
  await db.query("select public.foto_absen_selesaikan_hapus($1,true)", [job.id]);
  expect(
    (await db.query<{ n: number }>("select count(*)::int n from absensi"))
      .rows[0].n,
  ).toBe(1);
});
it("daily job is 03 WIB and invokes the authenticated worker rather than deleting storage metadata by SQL", async () => {
  const r = await db.query<{ schedule: string; command: string }>(
    "select schedule,command from cron.job",
  );
  expect(r.rows[0].schedule).toBe("0 20 * * *");
  expect(r.rows[0].command).toContain("jalankan(false)");
});

it("retention preview is read only, admin changes are versioned and automatic deletion follows selected age", async () => {
  await identity("finance");
  await expect(
    db.query("select public.pengaturan_retensi_foto() "),
  ).rejects.toThrow("Tidak diizinkan");
  await identity("owner");
  await db.exec(
    "insert into storage.objects values('absensi','eight',now()-interval '8 days','{}'),('absensi','six',now()-interval '6 days','{}')",
  );
  const preview = await db.query<{
    x: { hari: number; versi: number; jumlah: number };
  }>("select public.pengaturan_retensi_foto(7,'harian') x");
  expect(preview.rows[0].x.jumlah).toBe(2);
  expect(
    (
      await db.query<{ x: { hari: number } }>(
        "select public.pengaturan_retensi_foto() x",
      )
    ).rows[0].x.hari,
  ).toBe(30);
  await db.query("select public.pengaturan_retensi_foto(7,'harian',1,true)");
  await expect(
    db.query("select public.pengaturan_retensi_foto(30,'harian',1,true)"),
  ).rejects.toThrow("Pengaturan berubah");
  await expect(
    db.query("select public.pengaturan_retensi_foto(8,'harian')"),
  ).rejects.toThrow("tidak valid");
  await identity("", "service_role");
  expect(
    (
      await db.query<{ x: string[] }>(
        "select public.antrean_foto_absen_bersih(repeat('ab',32)) x",
      )
    ).rows[0].x,
  ).toEqual(["old", "eight"]);
  const p = await db.query<{ x: { files: { path: string }[] } }>(
    "select public.foto_absen_siapkan_hapus(array['eight','six'],true,repeat('ab',32)) x",
  );
  expect(p.rows[0].x.files.map((f) => f.path)).toEqual(["eight"]);
  expect(
    (await db.query<{ n: number }>("select count(*)::int n from absensi"))
      .rows[0].n,
  ).toBe(1);
});
it("end-of-month window is calendar-aware including February and year boundaries", async () => {
  await identity("owner");
  await db.query(
    "select public.pengaturan_retensi_foto(7,'akhir_bulan',2,true)",
  );
  for (const [day, expected] of [
    ["2026-02-20", false],
    ["2026-02-21", true],
    ["2026-02-28", true],
    ["2026-12-23", false],
    ["2026-12-24", true],
    ["2027-01-01", false],
  ] as const) {
    const r = await db.query<{ x: boolean }>(
      "select retensi_absen_internal.layak('2025-01-01'::timestamptz,($1||' 03:00:00+07')::timestamptz) x",
      [day],
    );
    expect(r.rows[0].x).toBe(expected);
  }
});
