import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { topikSiaran } from "../siaran";

it("memetakan filter postgres_changes ke topik siaran", () => {
  expect(topikSiaran({ table: "stok" })).toBe("t:stok");
  expect(topikSiaran({ table: "absensi", filter: "outlet_id=eq.abc" })).toBe("t:absensi:outlet:abc");
  expect(topikSiaran({ table: "notifikasi", filter: "pengguna_id=eq.u1" })).toBe("t:notifikasi:pengguna:u1");
  expect(topikSiaran({ table: "pengguna", filter: "id=eq.u1" })).toBe("t:pengguna:id:u1");
});

it("trigger siaran mengirim satu pesan per topik per transaksi dan tidak pernah menggagalkan penulisan", async () => {
  const db = new PGlite();
  try {
    const sql = readFileSync("supabase/migrations/20261213060000_realtime_broadcast.sql", "utf8");
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema realtime;
      create function auth.uid() returns uuid language sql as $$select null::uuid$$;
      create table realtime.messages(topic text, extension text, event text);
      alter table realtime.messages enable row level security;
      create function realtime.topic() returns text language sql as $$select ''$$;
      create function realtime.send(p jsonb, ev text, tp text, priv boolean) returns void language plpgsql as $$
      begin
        if current_setting('test.gagal', true) = '1' then raise exception 'realtime mati'; end if;
        insert into realtime.messages values (tp, 'broadcast', ev);
      end $$;`);
    const tabel = ["pengguna", "penugasan", "stok", "absensi", "pengajuan_izin", "tukar_shift", "titipan_masuk", "notifikasi", "sinyal_antrean_pos", "sinyal_dashboard"];
    for (const t of tabel) await db.exec(`create table public.${t}(id int primary key, outlet_id text, pengguna_id text, n int);`);
    await db.exec(sql);
    const topik = async () => (await db.query<{ topic: string }>("select topic from realtime.messages order by topic")).rows.map((r) => r.topic);

    await db.exec(`begin; insert into stok values (1,'o1',null,0),(2,'o2',null,0); update stok set n=1 where outlet_id='o1'; commit;`);
    expect(await topik()).toEqual(["t:stok", "t:stok:outlet:o1", "t:stok:outlet:o2"]);

    await db.exec(`delete from realtime.messages; insert into notifikasi values (1,null,'u9',0); insert into pengguna values (5,null,null,0);`);
    expect(await topik()).toEqual(["t:notifikasi", "t:notifikasi:pengguna:u9", "t:pengguna", "t:pengguna:id:5"]);

    // Pernyataan tanpa baris tidak mengirim apa pun.
    await db.exec(`delete from realtime.messages; update stok set n=2 where id=999;`);
    expect(await topik()).toEqual([]);

    // Realtime gagal: data tetap tersimpan.
    await db.exec(`set test.gagal='1'; insert into absensi values (1,'o1','u1',0); reset test.gagal;`);
    expect((await db.query("select * from absensi")).rows).toHaveLength(1);
  } finally {
    await db.close();
  }
});
