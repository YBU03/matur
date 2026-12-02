import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
it("dashboard revisions track corrections/warehouse/master and isolate outlet access without allowing client writes", async () => {
  const db = new PGlite();
  try {
    const sql = readFileSync(
      "supabase/migrations/20261202012600_sinyal_dashboard_ringan.sql",
      "utf8",
    );
    await db.exec(`create role anon;create role authenticated;create schema auth;create schema matur_internal;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function public.tgl_op(t timestamptz) returns date language sql as $$select ((t at time zone 'Asia/Jakarta')-interval '3 hours')::date$$;
 create function public.boleh_outlet(o uuid) returns boolean language sql as $$select o::text=current_setting('test.outlet',true)$$;
 create table outlet(id uuid primary key);
 create table pengguna(id uuid primary key,status text);
 create table penugasan(id uuid primary key,pengguna_id uuid,peran text,outlet_id uuid);
 grant usage on schema public,auth to authenticated;
 grant select on penugasan,pengguna to authenticated;
 insert into outlet values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
 insert into pengguna values('00000000-0000-0000-0000-000000000099','aktif');
 insert into penugasan values('00000000-0000-0000-0000-000000000098','00000000-0000-0000-0000-000000000099','pemantau_pos','00000000-0000-0000-0000-000000000002');`);
    const tables = [...sql.matchAll(/on public\.(\w+) for each/g)].map(
      (x) => x[1],
    );
    for (const t of new Set(tables))
      if (!["outlet", "pengguna", "penugasan"].includes(t))
        await db.exec(
          `create table ${t}(id uuid primary key,outlet_id uuid,transaksi_id uuid,sesi_id uuid,proyek_id uuid,total numeric);`,
        );
    await db.exec(
      sql.replace(
        "alter publication supabase_realtime add table public.sinyal_dashboard;",
        "",
      ),
    );
    const sidik = async () =>
      (await db.query<{ s: string }>("select public.sidik_dashboard() s"))
        .rows[0].s;
    const before = await sidik();
    await db.exec(
      `insert into transaksi(id,outlet_id,total) values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001',154000);update transaksi set total=0;insert into pembayaran(id,transaksi_id) values('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011');`,
    );
    expect(await sidik()).not.toBe(before);
    expect(
      (await db.query<{ total: string }>("select total::text from transaksi"))
        .rows[0].total,
    ).toBe("0");
    await db.exec(
      `set test.outlet='00000000-0000-0000-0000-000000000001';set role authenticated;`,
    );
    expect(
      (await db.query("select * from sinyal_dashboard")).rows,
    ).toHaveLength(1);
    await expect(
      db.exec("update sinyal_dashboard set revisi=0"),
    ).rejects.toThrow("permission denied");
    const own = await sidik();
    await db.exec(
      `reset role;insert into biaya_outlet(id,outlet_id) values('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000002');set role authenticated;`,
    );
    expect(await sidik()).toBe(own);
    await db.exec(
      `reset role;insert into stok(id,outlet_id) values('00000000-0000-0000-0000-000000000041',null);set role authenticated;`,
    );
    expect(await sidik()).not.toBe(own);
    await db.exec(
      `reset role;set test.outlet='';set test.uid='00000000-0000-0000-0000-000000000099';set role authenticated;`,
    );
    expect(
      (
        await db.query<{ outlet_id: string }>(
          "select outlet_id from sinyal_dashboard",
        )
      ).rows.map((x) => x.outlet_id),
    ).toEqual(["00000000-0000-0000-0000-000000000002"]);
    await db.exec("reset role;set role anon;");
    await expect(db.query("select public.sidik_dashboard()")).rejects.toThrow(
      "permission denied",
    );
  } finally {
    await db.close();
  }
});
