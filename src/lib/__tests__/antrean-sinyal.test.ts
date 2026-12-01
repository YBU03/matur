import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
it("signals paid transaction and item changes without changing sales; RLS isolates outlets and denies client writes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create schema matur_internal;
 create table public.outlet(id uuid primary key);
 create function public.boleh_outlet(o uuid) returns boolean language sql stable as $$select o::text=current_setting('test.outlet',true)$$;
 create table public.transaksi(id uuid primary key,outlet_id uuid references outlet,mode text,status text,total numeric);
 create table public.item_transaksi(id uuid primary key,transaksi_id uuid references transaksi,nama text);
 insert into outlet values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');`);
    const sql = readFileSync(
      "supabase/migrations/20261201072745_antrean_barista_realtime.sql",
      "utf8",
    );
    await db.exec(
      sql.replace(
        "alter publication supabase_realtime add table public.sinyal_antrean_pos;",
        "",
      ),
    );
    await db.exec(
      `insert into transaksi values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','asli','draft',12000);`,
    );
    expect(
      (await db.query("select * from sinyal_antrean_pos")).rows,
    ).toHaveLength(0);
    await db.exec(
      `update transaksi set status='lunas'; insert into item_transaksi values('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','Kopi'); update item_transaksi set nama='Kopi revisi';`,
    );
    expect(
      (
        await db.query<{ revisi: number }>(
          "select revisi::int from sinyal_antrean_pos",
        )
      ).rows[0].revisi,
    ).toBe(3);
    expect(
      (await db.query<{ total: string }>("select total::text from transaksi"))
        .rows[0].total,
    ).toBe("12000");
    await db.exec(
      `insert into transaksi values('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000002','asli','lunas',20000); grant usage on schema public to authenticated; set test.outlet='00000000-0000-0000-0000-000000000001'; set role authenticated;`,
    );
    expect(
      (await db.query("select * from sinyal_antrean_pos")).rows,
    ).toHaveLength(1);
    await expect(db.exec("delete from sinyal_antrean_pos")).rejects.toThrow(
      /permission denied/,
    );
    await db.exec(
      "reset role; delete from item_transaksi; update transaksi set status='dihapus' where total=12000;",
    );
    expect(
      (
        await db.query<{ revisi: number }>(
          "select revisi::int from sinyal_antrean_pos where outlet_id='00000000-0000-0000-0000-000000000001'",
        )
      ).rows[0].revisi,
    ).toBe(5);
  } finally {
    await db.close();
  }
});
