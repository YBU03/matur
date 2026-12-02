import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, it, expect } from "vitest";
const db = new PGlite();
const id = (n: number) =>
  `71000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [
  owner,
  cash,
  spv,
  finance,
  o,
  other,
  menu,
  variant,
  sesi,
  permit,
  device,
] = Array.from({ length: 11 }, (_, i) => id(i + 1));
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
  (await db.query<T>(sql, p)).rows;
const as = async (uid: string) => {
  await q("select set_config('test.uid',$1,false)", [uid]);
};
const call = async <T = Record<string, unknown>>(fn: string, p: unknown) =>
  (await q<{ v: T }>(`select ${fn}($1::jsonb) v`, [JSON.stringify(p)]))[0].v;
const src = (name: string) =>
  readFileSync(new URL(name, import.meta.url), "utf8");
const config = (extra: Record<string, unknown> = {}) => ({
  nama: "Promo Uji",
  aktif: true,
  mulai: "2026-01-01",
  selesai: "2030-12-31",
  jam_mulai: "00:00",
  jam_selesai: "23:59:59",
  semua_outlet: false,
  outlet_ids: [o],
  aturan: [
    { menu_id: menu, varian_ids: [], jenis: "harga_akhir", nilai: 6000 },
  ],
  kuota: 3,
  per_menu: false,
  bersama: false,
  boleh_manual: false,
  ...extra,
});
const basket = (promo: string, extra: Record<string, unknown> = {}) => ({
  request_id: crypto.randomUUID(),
  promo_id: promo,
  outlet_id: o,
  sesi_id: sesi,
  izin_id: permit,
  device_token: "device",
  pos_token: "token",
  kanal: "langsung",
  diskon: 0,
  items: [{ menu_id: menu, varian_ids: [], qty: 1 }],
  ...extra,
});
const sale = (
  b: Record<string, unknown>,
  quote: string,
  extra: Record<string, unknown> = {},
) => ({
  ...b,
  client_id: crypto.randomUUID(),
  promo_quote: quote,
  metode: "tunai",
  ...extra,
});
let promo: string;
beforeAll(async () => {
  await db.exec(`create role anon;create role authenticated;create schema auth;create schema extensions;create schema matur_internal;create schema pos_kas_internal;create schema storage;
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create function storage.foldername(text) returns text[] language sql immutable as $$select (string_to_array($1,'/'))[1:1]$$;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function extensions.digest(text,text) returns bytea language sql immutable as $$select decode(md5($1),'hex')$$;
 set check_function_bodies=off;`);
  await db.exec(src("./fixtures/pos-team-baseline.sql"));
  await db.exec(`set check_function_bodies=on;
 create table matur_internal.pos_izin(id uuid primary key,sesi_id uuid,perangkat_id uuid,token_hash text,katalog jsonb,ditarik_at timestamptz,sampai_at timestamptz default now()+interval '24 hours');
 create function pos_kas_internal.perangkat_langsung(uuid,text) returns uuid language sql as $$select case when $1='${o}'::uuid and $2='device' and auth.uid()='${cash}'::uuid then '${device}'::uuid end$$;
 create function public.tgl_op(timestamptz) returns date language sql immutable as $$select ($1 at time zone 'Asia/Jakarta'-interval '3 hours')::date$$;
 create function public.awal_op(date) returns timestamptz language sql immutable as $$select ($1+time '03:00') at time zone 'Asia/Jakarta'$$;
 alter table sesi_kas add column rekap_status text;
 alter table transaksi drop constraint transaksi_status_check;
 insert into outlet(id,nama) values('${o}','Outlet A'),('${other}','Outlet B');
 insert into pengguna(id,nama,email) values('${owner}','Owner','owner@test'),('${cash}','Cash','cash@test'),('${spv}','SPV','spv@test'),('${finance}','Finance','finance@test');
 insert into penugasan(pengguna_id,peran,outlet_id) values('${owner}','owner',null),('${cash}','kasir','${o}'),('${spv}','spv','${o}'),('${finance}','finance',null);
 insert into menu(id,nama,harga_langsung,harga_ojol) values('${menu}','Kopi',10000,12000);
 insert into varian(id,menu_id,grup,nama,tambahan_harga) values('${variant}','${menu}','Extra','Susu',2000);
 insert into sesi_kas(id,outlet_id,kasir_id) values('${sesi}','${o}','${cash}');
 insert into matur_internal.pos_izin(id,sesi_id,perangkat_id,token_hash,katalog) values('${permit}','${sesi}','${device}',encode(extensions.digest('token','sha256'),'hex'),'{"menu":{"${menu}":{"langsung":10000,"ojol":12000}},"varian":{"${variant}":2000}}');
 insert into perusahaan(nama,batas_diskon_persen) values('Ruma Uji',10);`);
  await db.exec(
    src(
      "../../../supabase/migrations/20261110035014_pos_extra_shot_rekap.sql",
    ).split("do $patch$")[0],
  );
  await db.exec(src("./fixtures/promo-checkout-baseline.sql"));
  await db.exec(
    src("../../../supabase/migrations/20261118033002_promo_diskon_pos.sql"),
  );
  await db.exec(
    src("../../../supabase/migrations/20261118040314_promo_subsidi_kantor.sql"),
  );
  await db.exec(
    src(
      "../../../supabase/migrations/20261118064829_voucher_per_transaksi.sql",
    ),
  );
  await db.exec(
    src("../../../supabase/migrations/20261118142331_promo_slot_hari_kuota.sql"),
  );
  await db.exec(
    src("../../../supabase/migrations/20261118234109_promo_mitra.sql"),
  );
  await db.exec(
    src("../../../supabase/migrations/20261120224147_promo_kuota_sebagian.sql"),
  );
  await db.exec(src("../../../supabase/migrations/20261126023652_promo_batas_transaksi.sql"));
  await db.exec(src("../../../supabase/migrations/20261127023715_promo_archive.sql"));
  await db.exec(src("../../../supabase/migrations/20261130085259_promo_performa_campaign.sql"));
  await db.exec(src("../../../supabase/migrations/20261202015254_voucher_dan_analisis_penjualan.sql").split("-- Narrow sales-only projection")[0]);
  await as(owner);
  promo = await call<string>("simpan_promo", config());
}, 30000);
afterAll(() => db.close());
it("permissions, optimistic edits, private tables and invoker wrapper", async () => {
  await as(cash);
  await expect(call("simpan_promo", config())).rejects.toThrow(/SPV/);
  await as(spv);
  await expect(
    call("simpan_promo", config({ outlet_ids: [other] })),
  ).rejects.toThrow(/SPV/);
  await expect(
    call("simpan_promo", config({ semua_outlet: true })),
  ).rejects.toThrow(/SPV/);
  await as(owner);
  await expect(
    call("simpan_promo", config({ id: promo, versi: 0 })),
  ).rejects.toThrow(/diubah/);
  const [r] = await q(
    "select has_table_privilege('authenticated','promo_internal.promo','select') direct,has_function_privilege('anon','public.pesan_promo(jsonb)','execute') anon,has_function_privilege('authenticated','promo_internal.pakai(jsonb,uuid,bigint)','execute') consume,(select prosecdef from pg_proc where oid='public.simpan_promo(jsonb)'::regprocedure) definer",
  );
  expect(r).toEqual({
    direct: false,
    anon: false,
    consume: false,
    definer: false,
  });
  await as("");
  await expect(call("simpan_promo", config())).rejects.toThrow(/Masuk/);
});
it("reserves capacity idempotently, rejects forged basket/token/outlet and releases it", async () => {
  await as(cash);
  const b = basket(promo);
  const quote = await call("pesan_promo", b);
  expect(quote.diskon).toBe(4000);
  expect(quote.sisa).toEqual({ semua: 2 });
  expect(await call("pesan_promo", b)).toEqual(quote);
  await expect(
    call("pesan_promo", {
      ...b,
      items: [{ menu_id: menu, varian_ids: [], qty: 2 }],
    }),
  ).rejects.toThrow(/ID reservasi/);
  await expect(
    call("pesan_promo", basket(promo, { pos_token: "bad" })),
  ).rejects.toThrow(/Sesi POS/);
  await expect(
    call("pesan_promo", basket(promo, { outlet_id: other })),
  ).rejects.toThrow(/diizinkan/);
  // Sisa 2, pesan 3: dua cup promo, satu cup harga normal (tidak lagi ditolak).
  const sebagian = await call(
    "pesan_promo",
    basket(promo, { items: [{ menu_id: menu, varian_ids: [], qty: 3 }] }),
  );
  expect(sebagian).toMatchObject({ diskon: 8000, sisa: { semua: 0 }, lebih: { [menu]: 1 } });
  await q("select lepas_promo($1)", [sebagian.id]);
  await q("select lepas_promo($1)", [quote.id]);
  await q("select lepas_promo($1)", [quote.id]);
  const full = await call(
    "pesan_promo",
    basket(promo, { items: [{ menu_id: menu, varian_ids: [], qty: 3 }] }),
  );
  expect(full.sisa).toEqual({ semua: 0 });
  await q("select lepas_promo($1)", [full.id]);
});
it("checkout atomically applies approved discount without PIN, retries once, preserves snapshot after config change", async () => {
  await as(cash);
  const b = basket(promo),
    quote = await call("pesan_promo", b);
  const p = sale(b, quote.id as string);
  const paid = await call("matur_internal.buat_transaksi", p);
  expect(paid.total).toBe(6000);
  expect(paid.diskon).toBe(4000);
  await q(
    "update promo_internal.pesanan set sampai_at=now()-interval '1 hour' where id=$1",
    [quote.id],
  );
  expect((await call("matur_internal.buat_transaksi", p)).id).toBe(paid.id);
  await as(owner);
  await call(
    "simpan_promo",
    config({ id: promo, versi: 1, nama: "Nama baru", aktif: false }),
  );
  expect(
    (await q("select promo_snapshot from transaksi where id=$1", [paid.id]))[0]
      .promo_snapshot,
  ).toMatchObject({ nama: "Promo Uji", diskon: 4000 });
  await q("update transaksi set status='void' where id=$1", [paid.id]);
  expect(
    (
      await q("select status from promo_internal.pesanan where id=$1", [
        quote.id,
      ])
    )[0].status,
  ).toBe("lepas");
  await q("update transaksi set status='lunas' where id=$1", [paid.id]);
  expect(
    (
      await q("select status from promo_internal.pesanan where id=$1", [
        quote.id,
      ])
    )[0].status,
  ).toBe("pakai");
});
it("supports percent, per-item amount, variant qualification and frozen catalog prices", async () => {
  for (const [jenis, nilai, diskon] of [
    ["persen", 25, 3000],
    ["potongan", 2500, 2500],
    ["harga_akhir", 7000, 5000],
  ] as const) {
    await as(owner);
    const pid = await call<string>(
      "simpan_promo",
      config({
        kuota: null,
        aturan: [{ menu_id: menu, varian_ids: [variant], jenis, nilai }],
      }),
    );
    await as(cash);
    await expect(call("pesan_promo", basket(pid))).rejects.toThrow(/memenuhi/);
    const b = basket(pid, {
        items: [{ menu_id: menu, varian_ids: [variant], qty: 2 }],
      }),
      quote = await call("pesan_promo", b);
    expect(quote.diskon).toBe(diskon * 2);
    await q("update menu set harga_langsung=99999 where id=$1", [menu]);
    const paid = await call(
      "matur_internal.buat_transaksi",
      sale(b, quote.id as string, {
        _katalog: { menu: { [menu]: { langsung: 1 } } },
      }),
    );
    expect(paid.subtotal).toBe(24000);
    expect(paid.total).toBe(24000 - diskon * 2);
    await q("update menu set harga_langsung=10000 where id=$1", [menu]);
  }
});
it("failed payment rolls back use; manual stacking/approval and offline protection remain enforced", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({ boleh_manual: true, kuota: 1 }),
  );
  await as(cash);
  const b = basket(pid, { diskon: 500 }),
    quote = await call("pesan_promo", b);
  const p = sale(b, quote.id as string, { diterima: 1 });
  await expect(call("matur_internal.buat_transaksi", p)).rejects.toThrow(
    /kurang/,
  );
  expect(
    (
      await q("select status from promo_internal.pesanan where id=$1", [
        quote.id,
      ])
    )[0].status,
  ).toBe("pesan");
  await expect(
    call("matur_internal.buat_transaksi", { ...p, sinkron_offline: true }),
  ).rejects.toThrow(/Reservasi/);
  await expect(
    call("matur_internal.buat_transaksi", { ...p, diskon: 999 }),
  ).rejects.toThrow(/Reservasi/);
  expect(
    (await call("matur_internal.buat_transaksi", { ...p, diterima: 10000 }))
      .total,
  ).toBe(5500);
  await as(owner);
  const another = await call<string>(
    "simpan_promo",
    config({ kuota: null, boleh_manual: true }),
  );
  await as(cash);
  const large = basket(another, { diskon: 1000 }),
    largeQuote = await call("pesan_promo", large);
  await expect(
    call("matur_internal.buat_transaksi", sale(large, largeQuote.id as string)),
  ).rejects.toThrow(/SPV/);
});
it("expiry returns capacity and void restoration cannot overbook the last quota", async () => {
  await as(owner);
  const pid = await call<string>("simpan_promo", config({ kuota: 1 }));
  await as(cash);
  const expired = await call("pesan_promo", basket(pid));
  await q(
    "update promo_internal.pesanan set sampai_at=now()-interval '1 minute' where id=$1",
    [expired.id],
  );
  const b = basket(pid),
    quote = await call("pesan_promo", b),
    paid = await call(
      "matur_internal.buat_transaksi",
      sale(b, quote.id as string),
    );
  await q("update transaksi set status='void' where id=$1", [paid.id]);
  const next = await call("pesan_promo", basket(pid));
  await expect(
    q("update transaksi set status='lunas' where id=$1", [paid.id]),
  ).rejects.toThrow(/Kuota/);
  await q("select lepas_promo($1)", [next.id]);
  await q("update transaksi set status='lunas' where id=$1", [paid.id]);
});
it("finance report and actual authenticated RPC access work without direct private table grants", async () => {
  await db.exec(
    "grant usage on schema auth,public to authenticated;grant execute on function auth.uid() to authenticated",
  );
  await as(finance);
  await db.exec("set role authenticated");
  try {
    expect(
      (
        await q<{ v: unknown[] }>(
          "select laporan_promo(null,current_date-1,current_date+1) v",
        )
      )[0].v.length,
    ).toBeGreaterThan(0);
    await expect(q("select * from promo_internal.promo")).rejects.toThrow(
      /permission denied/,
    );
    await expect(call("simpan_promo", config())).rejects.toThrow(/SPV/);
  } finally {
    await db.exec("reset role");
  }
});
it("per-menu quota counts each menu separately; shared versus per-outlet quota works", async () => {
  const menu2 = id(20),
    sesi2 = id(21),
    permit2 = id(22);
  await q(
    "insert into menu(id,nama,harga_langsung,harga_ojol) values($1,'Teh',8000,9000)",
    [menu2],
  );
  await q(
    "insert into penugasan(pengguna_id,peran,outlet_id) values($1,'kasir',$2)",
    [cash, other],
  );
  await q("insert into sesi_kas(id,outlet_id,kasir_id) values($1,$2,$3)", [
    sesi2,
    other,
    cash,
  ]);
  await q(
    "update matur_internal.pos_izin set katalog=jsonb_set(katalog,array['menu',$1],'{\"langsung\":8000,\"ojol\":9000}')",
    [menu2],
  );
  await q(
    "insert into matur_internal.pos_izin(id,sesi_id,perangkat_id,token_hash,katalog) select $1,$2,perangkat_id,token_hash,katalog from matur_internal.pos_izin where id=$3",
    [permit2, sesi2, permit],
  );
  await db.exec(
    `create or replace function pos_kas_internal.perangkat_langsung(uuid,text) returns uuid language sql as $$select case when $1 in ('${o}'::uuid,'${other}'::uuid) and $2='device' and auth.uid()='${cash}'::uuid then '${device}'::uuid end$$`,
  );
  for (const shared of [false, true]) {
    await as(owner);
    const pid = await call<string>(
      "simpan_promo",
      config({
        outlet_ids: [o, other],
        kuota: 1,
        per_menu: true,
        bersama: shared,
        aturan: [
          { menu_id: menu, varian_ids: [], jenis: "potongan", nilai: 1000 },
          { menu_id: menu2, varian_ids: [], jenis: "potongan", nilai: 1000 },
        ],
      }),
    );
    await as(cash);
    const two = await call(
      "pesan_promo",
      basket(pid, {
        items: [
          { menu_id: menu, varian_ids: [], qty: 1 },
          { menu_id: menu2, varian_ids: [], qty: 1 },
        ],
      }),
    );
    expect(two.sisa).toEqual({ [menu]: 0, [menu2]: 0 });
    const elsewhere = basket(pid, {
      outlet_id: other,
      sesi_id: sesi2,
      izin_id: permit2,
    });
    if (shared)
      await expect(call("pesan_promo", elsewhere)).rejects.toThrow(/Kuota/);
    else expect((await call("pesan_promo", elsewhere)).diskon).toBe(1000);
  }
});
it("rejects expired/disabled promos, unapproved manual stacking, and invalid quantities", async () => {
  await as(owner);
  const disabled = await call<string>("simpan_promo", config({ aktif: false })),
    expired = await call<string>(
      "simpan_promo",
      config({ mulai: "2020-01-01", selesai: "2020-01-02" }),
    ),
    pid = await call<string>("simpan_promo", config());
  await as(cash);
  for (const p of [disabled, expired])
    await expect(call("pesan_promo", basket(p))).rejects.toThrow(/tidak aktif/);
  await expect(
    call("pesan_promo", basket(pid, { diskon: 100 })),
  ).rejects.toThrow(/digabung/);
  await expect(
    call(
      "pesan_promo",
      basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 0 }] }),
    ),
  ).rejects.toThrow(/Jumlah/);
});
it("ordinary checkout stays unchanged and reservation owner is enforced", async () => {
  await as(cash);
  const p = sale(basket(promo), "");
  delete (p as Record<string, unknown>).promo_quote;
  expect((await call("matur_internal.buat_transaksi", p)).total).toBe(10000);
  await as(owner);
  const pid = await call<string>("simpan_promo", config());
  await as(cash);
  const b = basket(pid),
    quote = await call("pesan_promo", b);
  await as(spv);
  await expect(
    call("matur_internal.buat_transaksi", sale(b, quote.id as string)),
  ).rejects.toThrow(/Reservasi/);
  await q("select lepas_promo($1)", [quote.id]);
  expect(
    (
      await q("select status from promo_internal.pesanan where id=$1", [
        quote.id,
      ])
    )[0].status,
  ).toBe("pesan");
});
it("full office subsidy accepts zero customer payment, creates one receivable and preserves stock/HPP workflow", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({
      subsidi: true,
      nama_subsidi: "Subsidi Opening",
      kuota: 2,
      aturan: [{ menu_id: menu, varian_ids: [], jenis: "gratis", nilai: 100 }],
    }),
  );
  await as(cash);
  const b = basket(pid),
    quote = await call("pesan_promo", b);
  expect(quote).toMatchObject({
    diskon: 10000,
    subsidi: true,
    nama_subsidi: "Subsidi Opening",
  });
  const p = sale(b, quote.id as string),
    paid = await call("matur_internal.buat_transaksi", p);
  expect(paid.total).toBe(0);
  expect((await call("matur_internal.buat_transaksi", p)).id).toBe(paid.id);
  const [t] = await q(
    "select * from promo_internal.tagihan where transaksi_id=$1",
    [paid.id],
  );
  expect(t).toMatchObject({
    nama: "Subsidi Opening",
    nominal: 10000,
    nominal_awal: 10000,
  });
  expect(
    (
      await q("select count(*)::int n from pembayaran where transaksi_id=$1", [
        paid.id,
      ])
    )[0].n,
  ).toBe(0);
  const q2 = await call("pesan_promo", basket(pid));
  await expect(
    call(
      "matur_internal.buat_transaksi",
      sale(b, q2.id as string, { diterima: 10000 }),
    ),
  ).rejects.toThrow(/tidak menerima/);
  await q("select lepas_promo($1)", [q2.id]);
  await as(owner);
  await expect(
    call(
      "simpan_promo",
      config({
        aturan: [
          { menu_id: menu, varian_ids: [], jenis: "gratis", nilai: 100 },
        ],
      }),
    ),
  ).rejects.toThrow(/harus memakai subsidi/);
});
it("partial subsidy can be renamed and corrected by Accounting with version and reason; sale stays frozen", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({ subsidi: true, nama_subsidi: "Subsidi Kantor", kuota: null }),
  );
  await as(cash);
  const b = basket(pid),
    quote = await call("pesan_promo", b);
  const paid = await call(
    "matur_internal.buat_transaksi",
    sale(b, quote.id as string),
  );
  expect(paid.total).toBe(6000);
  const [t] = await q(
    "select * from promo_internal.tagihan where transaksi_id=$1",
    [paid.id],
  );
  await expect(
    call("edit_tagihan_subsidi", {
      id: t.id,
      versi: 1,
      nama: "Marketing",
      nominal: 4500,
      alasan: "Revisi",
    }),
  ).rejects.toThrow(/Accounting/);
  await as(finance);
  await expect(
    call("edit_tagihan_subsidi", {
      id: t.id,
      versi: 1,
      nama: "Marketing",
      nominal: 4500,
      alasan: "",
    }),
  ).rejects.toThrow(/alasan/);
  await call("edit_tagihan_subsidi", {
    id: t.id,
    versi: 1,
    nama: "Marketing",
    nominal: 4500,
    alasan: "Revisi perjanjian",
    catatan: "Subsidi pusat",
  });
  await expect(
    call("edit_tagihan_subsidi", {
      id: t.id,
      versi: 1,
      nama: "X",
      nominal: 5000,
      alasan: "Lama",
    }),
  ).rejects.toThrow(/berubah/);
  expect(
    (
      await q("select total,promo_snapshot from transaksi where id=$1", [
        paid.id,
      ])
    )[0],
  ).toMatchObject({
    total: 6000,
    promo_snapshot: { nama_subsidi: "Subsidi Kantor", diskon: 4000 },
  });
});
it("settlement is idempotent, validates proof/amount, can be corrected and handles paid void with refund", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({ subsidi: true, kuota: null }),
  );
  await as(cash);
  const b = basket(pid),
    quote = await call("pesan_promo", b),
    paid = await call(
      "matur_internal.buat_transaksi",
      sale(b, quote.id as string),
    );
  const [t] = await q(
    "select * from promo_internal.tagihan where transaksi_id=$1",
    [paid.id],
  );
  await as(finance);
  const file = `${finance}/bukti.pdf`;
  await q(
    "insert into storage.objects(bucket_id,name) values('subsidi-bukti',$1)",
    [file],
  );
  const pay = {
    request_id: crypto.randomUUID(),
    id: t.id,
    versi: 1,
    tanggal: new Date().toISOString().slice(0, 10),
    jumlah: 2000,
    bukti: file,
    catatan: "Transfer kantor",
  };
  await expect(
    call("bayar_tagihan_subsidi", { ...pay, bukti: "wrong/proof.pdf" }),
  ).rejects.toThrow(/bukti/);
  const entry = await call<string>("bayar_tagihan_subsidi", pay);
  expect(await call("bayar_tagihan_subsidi", pay)).toBe(entry);
  await expect(
    call("bayar_tagihan_subsidi", {
      ...pay,
      request_id: crypto.randomUUID(),
      versi: 2,
      jumlah: 3000,
    }),
  ).rejects.toThrow(/melebihi/);
  await expect(
    call("edit_tagihan_subsidi", {
      id: t.id,
      versi: 2,
      nama: "Subsidi",
      nominal: 1000,
      alasan: "Turunkan",
    }),
  ).rejects.toThrow(/di bawah/);
  await call("batal_bayar_subsidi", {
    id: entry,
    versi: 2,
    alasan: "Salah nominal",
  });
  await call("bayar_tagihan_subsidi", {
    ...pay,
    request_id: crypto.randomUUID(),
    versi: 3,
    jumlah: 4000,
  });
  await q("update transaksi set status='void' where id=$1", [paid.id]);
  const rows = (
    await q<{ v: { id: string; target: number; terbayar: number }[] }>(
      "select laporan_subsidi(null,current_date-1,current_date+1) v",
    )
  )[0].v;
  expect(rows.find((x) => x.id === t.id)).toMatchObject({
    target: 0,
    terbayar: 4000,
  });
  await call("bayar_tagihan_subsidi", {
    ...pay,
    request_id: crypto.randomUUID(),
    versi: 4,
    jumlah: -4000,
    catatan: "Pengembalian transaksi void",
  });
  expect(
    (
      await q(
        "select coalesce(sum(jumlah),0)::int n from promo_internal.pelunasan where tagihan_id=$1 and batal_at is null",
        [t.id],
      )
    )[0].n,
  ).toBe(0);
  expect(
    (await q("select total from transaksi where id=$1", [paid.id]))[0].total,
  ).toBe(6000);
  await as(cash);
  await expect(
    q("select laporan_subsidi(null,current_date,current_date)"),
  ).rejects.toThrow(/Accounting/);
});
it("marketing report reconciles ordinary discounts and subsidies once and preserves zero-payment sale costs", async () => {
  await as(owner);
  const rows = (
    await q<{
      v: {
        id: string;
        status: string;
        diskon: number;
        subsidi: number;
        total: number;
        subtotal: number;
      }[];
    }>("select laporan_marketing_diskon(null,current_date-1,current_date+1) v")
  )[0].v;
  expect(rows.some((r) => r.subsidi > 0 && r.total === 0)).toBe(true);
  expect(rows.some((r) => r.subsidi === 0 && r.diskon > 0)).toBe(true);
  for (const r of rows) {
    expect(Number(r.subtotal) - Number(r.diskon)).toBe(Number(r.total));
    expect(Number(r.subsidi)).toBeLessThanOrEqual(Number(r.diskon));
  }
  const ingredient = id(30);
  await q(
    "insert into bahan(id,nama,satuan_beli,satuan_pakai,harga_pokok) values($1,'Beans','kg','kg',2000)",
    [ingredient],
  );
  await q("insert into resep(menu_id,bahan_id,takaran) values($1,$2,1)", [
    menu,
    ingredient,
  ]);
  await q("insert into stok(outlet_id,bahan_id,jumlah) values($1,$2,10)", [
    o,
    ingredient,
  ]);
  const pid = await call<string>(
    "simpan_promo",
    config({
      subsidi: true,
      kuota: null,
      aturan: [{ menu_id: menu, varian_ids: [], jenis: "gratis", nilai: 100 }],
    }),
  );
  await as(cash);
  const b = basket(pid),
    quote = await call("pesan_promo", b),
    paid = await call(
      "matur_internal.buat_transaksi",
      sale(b, quote.id as string),
    );
  expect(
    (await q("select hpp_teoritis from transaksi where id=$1", [paid.id]))[0]
      .hpp_teoritis,
  ).toBe(2000);
  expect(
    Number(
      (
        await q("select jumlah from stok where outlet_id=$1 and bahan_id=$2", [
          o,
          ingredient,
        ])
      )[0].jumlah,
    ),
  ).toBe(9);
  await expect(
    q("select laporan_marketing_diskon(null,current_date,current_date)"),
  ).rejects.toThrow(/Accounting/);
});
it("transaction voucher applies Rp15000 once for one/many menus or quantities, yielding 48000 → 33000", async () => {
  const capp = id(40),
    caramel = id(41);
  await q(
    "insert into menu(id,nama,harga_langsung,harga_ojol) values($1,'Cappucino voucher',20000,20000),($2,'Caramel voucher',28000,28000)",
    [capp, caramel],
  );
  await q(
    "update matur_internal.pos_izin set katalog=jsonb_set(jsonb_set(katalog,array['menu',$1],'{\"langsung\":20000,\"ojol\":20000}'),array['menu',$2],'{\"langsung\":28000,\"ojol\":28000}') where id=$3",
    [capp, caramel, permit],
  );
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({
      cakupan: "transaksi",
      nilai_voucher: 15000,
      minimum_belanja: 15001,
      kuota: null,
      per_menu: true,
      aturan: [capp, caramel].map((menu_id) => ({
        menu_id,
        varian_ids: [],
        jenis: "potongan",
        nilai: 15000,
      })),
    }),
  );
  expect(
    (await q("select per_menu from promo_internal.promo where id=$1", [pid]))[0]
      .per_menu,
  ).toBe(false);
  await as(cash);
  for (const [items, expected] of [
    [[{ menu_id: capp, varian_ids: [], qty: 1 }], 5000],
    [[{ menu_id: caramel, varian_ids: [], qty: 1 }], 13000],
    [
      [
        { menu_id: capp, varian_ids: [], qty: 1 },
        { menu_id: caramel, varian_ids: [], qty: 1 },
      ],
      33000,
    ],
    [[{ menu_id: capp, varian_ids: [], qty: 2 }], 25000],
    [
      [
        { menu_id: capp, varian_ids: [], qty: 2 },
        { menu_id: caramel, varian_ids: [], qty: 1 },
      ],
      53000,
    ],
  ] as const) {
    const b = basket(pid, { items });
    const quote = await call("pesan_promo", b);
    expect(quote.diskon).toBe(15000);
    expect(quote.cakupan).toBe("transaksi");
    expect(await call("pesan_promo", b)).toEqual(quote);
    const p = sale(b, quote.id as string);
    const paid = await call("matur_internal.buat_transaksi", p);
    expect(paid.total).toBe(expected);
    expect(paid.diskon).toBe(15000);
    expect((await call("matur_internal.buat_transaksi", p)).id).toBe(paid.id);
    expect(
      (
        await q("select promo_snapshot from transaksi where id=$1", [paid.id])
      )[0].promo_snapshot,
    ).toMatchObject({ cakupan: "transaksi", nilai_voucher: 15000 });
  }
});
it("voucher checks minimum on eligible menus and caps discount without leaking it to ineligible items", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({
      cakupan: "transaksi",
      nilai_voucher: 15000,
      minimum_belanja: 15001,
      kuota: null,
    }),
  );
  await as(cash);
  await expect(call("pesan_promo", basket(pid))).rejects.toThrow(
    /Minimum belanja/,
  );
  await expect(
    call(
      "pesan_promo",
      basket(pid, {
        items: [
          { menu_id: menu, varian_ids: [], qty: 1 },
          { menu_id: id(41), varian_ids: [], qty: 1 },
        ],
      }),
    ),
  ).rejects.toThrow(/Minimum belanja/);
  await as(owner);
  const capped = await call<string>(
    "simpan_promo",
    config({
      cakupan: "transaksi",
      nilai_voucher: 15000,
      minimum_belanja: 0,
      kuota: null,
    }),
  );
  await as(cash);
  const q2 = await call(
    "pesan_promo",
    basket(capped, {
      items: [
        { menu_id: menu, varian_ids: [], qty: 1 },
        { menu_id: id(41), varian_ids: [], qty: 1 },
      ],
    }),
  );
  expect(q2.diskon).toBe(10000);
  await q("select lepas_promo($1)", [q2.id]);
  await expect(call("pesan_promo", basket(capped))).rejects.toThrow(
    /lebih dari nol/,
  );
  await expect(
    call(
      "pesan_promo",
      basket(capped, { items: [{ menu_id: id(41), varian_ids: [], qty: 1 }] }),
    ),
  ).rejects.toThrow(/memenuhi/);
});
it("voucher quota counts one transaction, not cups; void returns one use and scope changes revoke old reservations", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({
      cakupan: "transaksi",
      nilai_voucher: 15000,
      minimum_belanja: 0,
      kuota: 1,
    }),
  );
  await as(cash);
  const b = basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 3 }] }),
    quote = await call("pesan_promo", b);
  expect(quote.sisa).toEqual({ semua: 0 });
  await expect(
    call(
      "pesan_promo",
      basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 2 }] }),
    ),
  ).rejects.toThrow(/Kuota/);
  const paid = await call(
    "matur_internal.buat_transaksi",
    sale(b, quote.id as string),
  );
  expect(paid.total).toBe(15000);
  await q("update transaksi set status='void' where id=$1", [paid.id]);
  const next = await call(
    "pesan_promo",
    basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 2 }] }),
  );
  await q("select lepas_promo($1)", [next.id]);
  await as(owner);
  const old = await call<string>("simpan_promo", config({ kuota: null }));
  await as(cash);
  const before = basket(old),
    lease = await call("pesan_promo", before);
  await as(owner);
  await call(
    "simpan_promo",
    config({
      id: old,
      versi: 1,
      cakupan: "transaksi",
      nilai_voucher: 5000,
      kuota: null,
    }),
  );
  await as(cash);
  await expect(
    call("matur_internal.buat_transaksi", sale(before, lease.id as string)),
  ).rejects.toThrow(/berakhir/);
  expect((await call("pesan_promo", basket(old))).diskon).toBe(5000);
});

it("slot jam bebas, lewat tengah malam dan hari tertentu menentukan berlakunya promo", async () => {
  await as(owner);
  const pid = await call<string>(
    "simpan_promo",
    config({
      mulai: "2026-11-16",
      selesai: "2026-11-30",
      slot: [{ mulai: "15:00", selesai: "17:00" }, { mulai: "07:00", selesai: "10:00" }, { mulai: "21:00", selesai: "01:00" }],
      hari: [1, 2, 3, 4, 5],
      kuota: null,
    }),
  );
  const row = (await q<{ slot: unknown; hari: number[] }>("select slot, hari from promo_internal.promo where id=$1", [pid]))[0];
  expect(row.slot).toEqual([{ mulai: "07:00:00", selesai: "10:00:00" }, { mulai: "15:00:00", selesai: "17:00:00" }, { mulai: "21:00:00", selesai: "01:00:00" }]);
  expect(row.hari).toEqual([1, 2, 3, 4, 5]);
  const akhir = async (t: string) =>
    (await q<{ v: string | null }>("select to_char(promo_internal.akhir_slot(r,$2::timestamptz) at time zone 'Asia/Jakarta','YYYY-MM-DD HH24:MI') v from promo_internal.promo r where id=$1", [pid, t]))[0].v;
  expect(await akhir("2026-11-18 08:00+07")).toBe("2026-11-18 10:00"); // Rabu pagi
  expect(await akhir("2026-11-18 12:00+07")).toBeNull(); // di luar slot
  expect(await akhir("2026-11-18 16:59+07")).toBe("2026-11-18 17:00");
  expect(await akhir("2026-11-18 23:30+07")).toBe("2026-11-19 01:00"); // lewat tengah malam
  expect(await akhir("2026-11-19 00:30+07")).toBe("2026-11-19 01:00");
  expect(await akhir("2026-11-21 08:00+07")).toBeNull(); // Sabtu
  expect(await akhir("2026-11-21 00:30+07")).toBe("2026-11-21 01:00"); // sisa slot Jumat malam
  expect(await akhir("2026-11-22 00:30+07")).toBeNull(); // Sabtu malam tidak dipilih
  expect(await akhir("2026-12-01 08:00+07")).toBeNull(); // lewat periode
  await expect(call("simpan_promo", config({ slot: [{ mulai: "07:00", selesai: "07:00" }] }))).rejects.toThrow(/Jam promo/);
  await expect(call("simpan_promo", config({ hari: [] }))).rejects.toThrow(/hari/);
  // Promo lama/klien lama tanpa slot tetap 1 slot dari jam & setiap hari.
  const lama = await call<string>("simpan_promo", config({ jam_mulai: "06:00", jam_selesai: "09:00:00", kuota: null }));
  expect((await q("select slot, hari from promo_internal.promo where id=$1", [lama]))[0]).toEqual({ slot: [{ mulai: "06:00:00", selesai: "09:00:00" }], hari: [1, 2, 3, 4, 5, 6, 7] });
});

it("kasir menerima sisa kuota & akhir slot, laporan mencatat jam kuota habis", async () => {
  await as(owner);
  const pid = await call<string>("simpan_promo", config({ nama: "Kuota Laporan", kuota: 2 }));
  await as(cash);
  const list = (await q<{ v: { id: string; sisa_kuota: Record<string, number>; berakhir_at: string }[] }>("select daftar_promo($1,false) v", [o]))[0].v;
  const ini = list.find((x) => x.id === pid)!;
  expect(ini.sisa_kuota).toEqual({ semua: 2 });
  expect(ini.berakhir_at).toBeTruthy();
  const b = basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 2 }] }),
    quote = await call("pesan_promo", b);
  await call("matur_internal.buat_transaksi", sale(b, quote.id as string));
  const after = (await q<{ v: { id: string; sisa_kuota: Record<string, number> }[] }>("select daftar_promo($1,false) v", [o]))[0].v;
  expect(after.find((x) => x.id === pid)!.sisa_kuota).toEqual({ semua: 0 });
  await as(owner);
  const lap = (await q<{ v: { promo: string; kuota: number; terpakai: number; habis_at: string | null }[] }>("select laporan_kuota_promo(null,current_date-1,current_date+1) v"))[0].v;
  const baris = lap.find((x) => x.promo === "Kuota Laporan")!;
  expect(baris).toMatchObject({ kuota: 2, terpakai: 2 });
  expect(baris.habis_at).toBeTruthy();
});

it("Mitra hanya melihat promo aktif outletnya sendiri, beserta kuota & pemakaian", async () => {
  const mitra = id(90);
  await q("insert into pengguna(id,nama,email) values($1,'Mitra','mitra@test')", [mitra]);
  await q("insert into penugasan(pengguna_id,peran,outlet_id) values($1,'mitra',$2)", [mitra, o]);
  await as(owner);
  const aktif = await call<string>("simpan_promo", config({ nama: "Campaign Mitra", kuota: 5 }));
  await call<string>("simpan_promo", config({ nama: "Draft Nonaktif", aktif: false }));
  await call<string>("simpan_promo", config({ nama: "Outlet Lain", outlet_ids: [other] }));
  await as(cash);
  const b = basket(aktif, { items: [{ menu_id: menu, varian_ids: [], qty: 2 }] }), quote = await call("pesan_promo", b);
  await call("matur_internal.buat_transaksi", sale(b, quote.id as string));
  await as(mitra);
  const v = (await q<{ v: { promo: { id: string; nama: string; sisa_kuota: Record<string, number>; aturan: { menu_nama: string }[]; diubah_oleh?: string }[]; pemakaian: { promo: string; transaksi: number; potongan: number }[]; kuota: { promo: string; terpakai: number }[] } }>("select promo_mitra($1,current_date-1,current_date+1) v", [o]))[0].v;
  const nama = v.promo.map((p) => p.nama);
  expect(nama).toContain("Campaign Mitra");
  expect(nama).not.toContain("Draft Nonaktif");
  expect(nama).not.toContain("Outlet Lain");
  const c = v.promo.find((p) => p.id === aktif)!;
  expect(c.sisa_kuota).toEqual({ semua: 3 });
  expect(c.aturan[0].menu_nama).toBe("Kopi");
  expect(c.diubah_oleh).toBeUndefined();
  expect(v.pemakaian.find((p) => p.promo === "Campaign Mitra")).toMatchObject({ transaksi: 1, potongan: 8000 });
  expect(v.kuota.find((k) => k.promo === "Campaign Mitra")).toMatchObject({ terpakai: 2 });
  await expect(q("select promo_mitra($1,current_date,current_date)", [other])).rejects.toThrow(/diizinkan/);
});

it("satu nota berisi 3 menu promo dibayar sekali, void mengembalikan 3 kuota, reservasi ulang setelah keranjang berubah", async () => {
  await as(owner);
  const pid = await call<string>("simpan_promo", config({ nama: "Satu Nota", kuota: 3 }));
  await as(cash);
  // Keranjang awal 1 cup → reservasi, lalu keranjang jadi 3 cup: reservasi lama dilepas, pesan ulang.
  const awal = await call("pesan_promo", basket(pid));
  expect(awal.sisa).toEqual({ semua: 2 });
  await q("select lepas_promo($1)", [awal.id]);
  const b = basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 3 }] }), quote = await call("pesan_promo", b);
  expect(quote).toMatchObject({ diskon: 12000, subtotal: 30000, sisa: { semua: 0 } });
  // Reservasi lama yang sudah lepas tidak bisa dipakai bayar.
  await expect(call("matur_internal.buat_transaksi", sale(basket(pid), awal.id as string))).rejects.toThrow(/Reservasi promo/);
  const paid = await call("matur_internal.buat_transaksi", sale(b, quote.id as string));
  expect(paid).toMatchObject({ subtotal: 30000, diskon: 12000, total: 18000 });
  const sisa = async () => (await q<{ v: { id: string; sisa_kuota: Record<string, number> }[] }>("select daftar_promo($1,false) v", [o]))[0].v.find((x) => x.id === pid)!.sisa_kuota;
  expect(await sisa()).toEqual({ semua: 0 });
  await q("update transaksi set status='void' where id=$1", [paid.id]);
  expect(await sisa()).toEqual({ semua: 3 });
});

it("kuota terakhir tetap sah untuk reservasinya; penjualan normal berikutnya tidak terhalang", async () => {
  await as(owner);
  const pid = await call<string>("simpan_promo", config({ nama: "Normal sesudah kuota", kuota: 1 }));
  await as(cash);
  const b = basket(pid);
  const reserved = await call<{ id: string; sisa: Record<string, number> }>("pesan_promo", b);
  expect(reserved.sisa).toEqual({ semua: 0 });
  await expect(call("pesan_promo", basket(pid))).rejects.toThrow(/Kuota promo tidak cukup/);
  const discounted = await call<{ total: number }>("matur_internal.buat_transaksi", sale(b, reserved.id));
  expect(discounted.total).toBe(6000);
  const normal = sale(b, reserved.id);
  delete (normal as Record<string, unknown>).promo_quote;
  const regular = await call<{ total: number }>("matur_internal.buat_transaksi", normal);
  expect(regular.total).toBe(10000);
});

it("pesanan melebihi sisa kuota: item pertama dapat promo sesuai sisa, sisanya harga normal dalam satu nota", async () => {
  await as(owner);
  const pid = await call<string>("simpan_promo", config({ nama: "Kuota Sebagian", kuota: 3 }));
  await as(cash);
  // Sisa 3, pesan 4 (dua baris): 3 cup pertama promo (10.000 → 6.000), cup ke-4 harga normal.
  const b = basket(pid, { items: [{ menu_id: menu, varian_ids: [], qty: 2 }, { menu_id: menu, varian_ids: [variant], qty: 2 }] });
  const quote = await call<{ id: string; diskon: number; subtotal: number; sisa: Record<string, number>; rincian: Record<string, number>; lebih: Record<string, number> }>("pesan_promo", b);
  expect(quote.subtotal).toBe(2 * 10000 + 2 * 12000);
  // baris 1: 2 cup × 4.000; baris 2 (varian +2.000): 1 cup × 6.000, 1 cup normal
  expect(quote.diskon).toBe(2 * 4000 + 6000);
  expect(quote.rincian).toEqual({ [menu]: 3 });
  expect(quote.lebih).toEqual({ [menu]: 1 });
  expect(quote.sisa).toEqual({ semua: 0 });
  const paid = await call<{ total: number }>("matur_internal.buat_transaksi", sale(b, quote.id));
  expect(paid.total).toBe(44000 - 14000);
  // Kuota habis: semua item harga normal → pesan kuota (kasir beralih ke harga normal).
  await expect(call("pesan_promo", basket(pid))).rejects.toThrow(/^Kuota promo tidak cukup \(sisa 0\)/);
  // Promo tanpa batas kuota tidak terpengaruh.
  await as(owner);
  const bebas = await call<string>("simpan_promo", config({ nama: "Tanpa Kuota", kuota: null }));
  await as(cash);
  const q2 = await call<{ diskon: number; lebih: Record<string, number> }>("pesan_promo", basket(bebas, { items: [{ menu_id: menu, varian_ids: [], qty: 5 }] }));
  expect(q2.diskon).toBe(5 * 4000);
  expect(q2.lebih).toEqual({});
});

it("NGOPAG: minimum whole basket, coffee-only 20%, one Rp5000 cap, channels and final accounting",async()=>{
 await as(owner);
 const non=id(700);
 await db.exec(`insert into menu(id,nama,harga_langsung,harga_ojol) values('${non}','Snack',15000,15000);
 update matur_internal.pos_izin set katalog=jsonb_set(katalog,'{menu,${non}}','{"langsung":15000,"ojol":15000}') where id='${permit}'`);
 const cfg=config({nama:'NGOPAG',kuota:null,aturan:[{menu_id:menu,varian_ids:[],jenis:'persen',nilai:20}],batas_diskon:5000,dasar_minimum:'keranjang',minimum_belanja:25000,kanal_ids:['langsung','ruma_app']});
 const pid=await call<string>('simpan_promo',cfg);
 await as(cash);
 await expect(call('pesan_promo',basket(pid))).rejects.toThrow('Minimum total belanja');
 const mixed=basket(pid,{items:[{menu_id:menu,varian_ids:[],qty:1},{menu_id:non,varian_ids:[],qty:1}]});
 const qm=await call<{id:string;diskon:number;subtotal:number}>('pesan_promo',mixed);
 expect(qm.subtotal).toBe(25000);expect(qm.diskon).toBe(2000); // snack meets minimum, never discounted
 const b=basket(pid,{items:[{menu_id:menu,varian_ids:[],qty:3}]});
 const quote=await call<{id:string;diskon:number;diskon_sebelum_batas:number;batas_diskon:number}>('pesan_promo',b);
 expect(quote.diskon_sebelum_batas).toBe(6000);expect(quote.diskon).toBe(5000);expect(quote.batas_diskon).toBe(5000);
 const retry=await call('pesan_promo',b);expect(retry.diskon).toBe(5000);expect(retry.batas_diskon).toBe(5000);
 await expect(call('pesan_promo',basket(pid,{kanal:'gofood',items:b.items}))).rejects.toThrow('kanal');
 await expect(call('pesan_promo',basket(pid,{items:[{menu_id:non,varian_ids:[],qty:2}]}))).rejects.toThrow('Tidak ada item');
 const app=await call('pesan_promo',basket(pid,{kanal:'ruma_app',items:b.items}));expect(app.diskon).toBe(5000);
 const paid=await call<{total:number}>('matur_internal.buat_transaksi',sale(b,quote.id));expect(paid.total).toBe(25000);
 // stored snapshot verified through the consumed quote's transaction id
 const [row]=await q(`select t.diskon,t.total,t.promo_snapshot->>'batas_diskon' cap from transaksi t join promo_internal.pesanan r on r.transaksi_id=t.id where r.id=$1`,[quote.id]);
 expect(row).toMatchObject({diskon:5000,total:25000,cap:'5000'});
 await as(owner);
 await call('simpan_promo',{...cfg,id:pid,versi:1,batas_diskon:3000});
 await as(cash);await expect(call('matur_internal.buat_transaksi',sale(mixed,qm.id))).rejects.toThrow(/Reservasi|reserva/i);
});

const archive = async (i: string, v: number, pulihkan = false) =>
  (await q<{ id: string }>('select arsip_promo($1,$2,$3) id', [i,v,pulihkan]))[0].id;
it('archive invalidates unpaid quotes, hides cashier promo, preserves completed sale/accounting and audit; restore stays inactive',async()=>{
 await as(owner);
 const cfg=config({nama:'Arsip Simulasi',kuota:10});
 const pid=await call<string>('simpan_promo',cfg);
 await as(cash);
 const b=basket(pid), paidQuote=await call<{id:string}>('pesan_promo',b);
 const paid=await call<{id:string}>('matur_internal.buat_transaksi',sale(b,paidQuote.id));
 const waiting=basket(pid), unpaid=await call<{id:string}>('pesan_promo',waiting);
 const before=await q('select to_jsonb(t) row from transaksi t where id=$1',[paid.id]);
 await as(owner);
 const reportBefore=await q('select laporan_promo($1,current_date-1,current_date+1) row',[o]);
 await as(owner);expect(await archive(pid,1)).toBe(pid);
 const [archived]=await q('select aktif,diarsipkan_at,diarsipkan_oleh,diarsipkan_nama,versi from promo_internal.promo where id=$1',[pid]);
 expect(archived).toMatchObject({aktif:false,diarsipkan_oleh:owner,diarsipkan_nama:'Owner',versi:2});expect(archived.diarsipkan_at).toBeTruthy();
 expect(await q('select to_jsonb(t) row from transaksi t where id=$1',[paid.id])).toEqual(before);
 expect(await q('select laporan_promo($1,current_date-1,current_date+1) row',[o])).toEqual(reportBefore);
 expect((await q('select status from promo_internal.pesanan where id=$1',[unpaid.id]))[0].status).toBe('lepas');
 expect((await q('select status from promo_internal.pesanan where id=$1',[paidQuote.id]))[0].status).toBe('pakai');
 const list=(await q<{v:{id:string;diarsipkan_at:string}[]}>('select daftar_promo($1,true) v',[o]))[0].v;
 expect(list.find(x=>x.id===pid)?.diarsipkan_at).toBeTruthy();
 await expect(call('simpan_promo',{...cfg,id:pid,versi:2,aktif:true})).rejects.toThrow('diarsipkan');
 await expect(archive(pid,1,true)).rejects.toThrow('diubah pengguna lain');
 await as(cash);
 expect((await q<{v:{id:string}[]}>('select daftar_promo($1,false) v',[o]))[0].v.some(x=>x.id===pid)).toBe(false);
 await expect(call('pesan_promo',basket(pid))).rejects.toThrow('tidak aktif');
 await expect(call('matur_internal.buat_transaksi',sale(waiting,unpaid.id))).rejects.toThrow('diarsipkan');
 const normalSale={...sale(waiting,unpaid.id)};delete (normalSale as Record<string,unknown>).promo_quote;
 expect((await call('matur_internal.buat_transaksi',normalSale)).total).toBe(10000);
 await as(owner);await archive(pid,2,true);
 expect((await q('select aktif,diarsipkan_at,versi from promo_internal.promo where id=$1',[pid]))[0]).toMatchObject({aktif:false,diarsipkan_at:null,versi:3});
 await as(cash);await expect(call('pesan_promo',basket(pid))).rejects.toThrow('tidak aktif');
 await as(owner);await call('simpan_promo',{...cfg,id:pid,versi:3});
 await as(cash);expect((await call('pesan_promo',basket(pid))).diskon).toBe(4000);
 // Restore/reactivate never revives an already released quote.
 await expect(call('matur_internal.buat_transaksi',sale(waiting,unpaid.id))).rejects.toThrow('Reservasi promo berakhir');
 await as(owner);
 expect((await q('select aksi,pengguna_id from log_aktivitas where entitas_id=$1 and aksi in (\'arsip_promo\',\'pulihkan_promo\') order by id',[pid])).map(x=>x.aksi)).toEqual(['arsip_promo','pulihkan_promo']);
});
it('archive/restore enforces management scope and versions on the server, including finance/cashier/anonymous denial',async()=>{
 await as(owner);
 const own=await call<string>('simpan_promo',config({nama:'SPV sendiri'}));
 const foreign=await call<string>('simpan_promo',config({nama:'SPV lain',outlet_ids:[other]}));
 for(const uid of [cash,finance,'']){await as(uid);await expect(archive(own,1)).rejects.toThrow(/berwenang|Masuk/);}
 await as(spv);await expect(archive(foreign,1)).rejects.toThrow('berwenang');
 await archive(own,1);await expect(archive(own,1,true)).rejects.toThrow('diubah pengguna lain');
 await as(finance);await expect(archive(own,2,true)).rejects.toThrow('berwenang');
 await as(spv);await archive(own,2,true);
 expect((await q('select aktif,versi from promo_internal.promo where id=$1',[own]))[0]).toMatchObject({aktif:false,versi:3});
 expect((await q("select has_function_privilege('anon','public.arsip_promo(uuid,integer,boolean)','execute') allowed"))[0].allowed).toBe(false);
});

it('campaign analytics freezes selling prices, excludes void usage and enforces outlet/date guards without exposing HPP',async()=>{
 await as(owner);const pid=await call<string>('simpan_promo',config({nama:'Analisis',kuota:30,bersama:true}));
 await as(cash);const b=basket(pid,{items:[{menu_id:menu,varian_ids:[],qty:2}]});const quote=await call<{id:string}>('pesan_promo',b);const paid=await call<{id:string}>('matur_internal.buat_transaksi',sale(b,quote.id));
 await as(owner);
 const read=async(outlet:string|null=o)=>(await q<{v:import('../promo-performa').DataPerforma}>('select performa_promo($1,current_date-1,current_date+1) v',[outlet]))[0].v;
 const before=await q('select to_jsonb(t) row from transaksi t where id=$1',[paid.id]);
 const data=await read();const t=data.transaksi.find(t=>t.id===paid.id)!;
 expect(t.items[0]).toMatchObject({qty:2,harga:10000,nama:'Kopi'});expect(t.rincian[menu]).toBe(2);
 expect(JSON.stringify(data)).not.toMatch(/hpp|resep_hash|token_hash/);
 const quotas=data.kuota.filter(k=>k.promo_id===pid);expect(quotas.length).toBe(3);expect(quotas.reduce((s,k)=>s+k.kuota,0)).toBe(90);expect(quotas.reduce((s,k)=>s+k.terpakai,0)).toBe(2);
 await q('update menu set harga_langsung=99000 where id=$1',[menu]);expect((await read()).transaksi.find(t=>t.id===paid.id)?.items[0].harga).toBe(10000);await q('update menu set harga_langsung=10000 where id=$1',[menu]);
 expect(await q('select to_jsonb(t) row from transaksi t where id=$1',[paid.id])).toEqual(before);
 await q('update promo_internal.pesanan set outlet_id=$1 where transaksi_id=$2',[other,paid.id]);await q('update transaksi set outlet_id=$1 where id=$2',[other,paid.id]);
 const shared=await read(o);expect(shared.transaksi.some(t=>t.id===paid.id)).toBe(false);expect(shared.kuota.filter(k=>k.promo_id===pid).reduce((s,k)=>s+k.terpakai,0)).toBe(2);
 await q('update promo_internal.pesanan set outlet_id=$1 where transaksi_id=$2',[o,paid.id]);await q('update transaksi set outlet_id=$1 where id=$2',[o,paid.id]);
 await q("update transaksi set status='void' where id=$1",[paid.id]);expect((await read()).kuota.filter(k=>k.promo_id===pid).reduce((s,k)=>s+k.terpakai,0)).toBe(0);
 await as(finance);expect((await read()).transaksi.length).toBeGreaterThan(0);
 await as(spv);await expect(read(other)).rejects.toThrow();
 await as(cash);await expect(read()).rejects.toThrow();await as('');await expect(read()).rejects.toThrow();await as(owner);
 await expect(q("select performa_promo(null,'2026-01-01','2028-01-01')")).rejects.toThrow('366');
 expect((await q("select has_function_privilege('anon','public.performa_promo(uuid,date,date)','execute') allowed"))[0].allowed).toBe(false);
});
it('Pulang Lagi saves/edits and applies Rp5000 once at Rp35000 minimum, with any variants and no stacking',async()=>{
 await as(owner);
 const snack=id(9901);
 await q('insert into menu(id,nama,harga_langsung,harga_ojol) values($1,\'Snack voucher\',25000,25000)',[snack]);
 await q("update matur_internal.pos_izin set katalog=jsonb_set(katalog,array['menu',$1],'{\"langsung\":25000,\"ojol\":25000}') where id=$2",[snack,permit]);
 const cfg=config({nama:'Pulang Lagi',cakupan:'transaksi',nilai_voucher:5000,minimum_belanja:35000,dasar_minimum:'keranjang',kuota:null,boleh_manual:false,mulai:'2026-11-30',selesai:'2026-12-07',aturan:[{menu_id:menu,varian_ids:[],jenis:'persen',nilai:100},{menu_id:snack,varian_ids:[],jenis:'persen',nilai:100}]});
 const pid=await call<string>('simpan_promo',cfg);
 await call('simpan_promo',{...cfg,id:pid,versi:1});
 expect((await q('select nilai_voucher,minimum_belanja,versi from promo_internal.promo where id=$1',[pid]))[0]).toMatchObject({nilai_voucher:5000,minimum_belanja:35000,versi:2});
 // Explicit dates validate campaign boundaries; checkout uses an always-current clone to avoid time-dependent tests.
 const slot=await q('select promo_internal.akhir_slot(p,$2::timestamptz) at from promo_internal.promo p where id=$1',[pid,'2026-12-07T23:59:00+07:00']);expect(slot[0].at).toBeTruthy();
 for(const time of ['2026-11-29T12:00:00+07:00','2026-12-08T00:01:00+07:00'])expect((await q('select promo_internal.akhir_slot(p,$2::timestamptz) at from promo_internal.promo p where id=$1',[pid,time]))[0].at).toBeNull();
 await call('simpan_promo',{...cfg,id:pid,versi:2,mulai:'2026-01-01',selesai:'2030-12-31'});
 await as(cash);
 await expect(call('pesan_promo',basket(pid,{items:[{menu_id:menu,varian_ids:[],qty:3}]}))).rejects.toThrow('Minimum total belanja');
 for(const [items,normal,bayar] of [
  [[{menu_id:menu,varian_ids:[],qty:1},{menu_id:snack,varian_ids:[],qty:1}],35000,30000],
  [[{menu_id:menu,varian_ids:[],qty:4}],40000,35000],
  [[{menu_id:menu,varian_ids:[variant],qty:1},{menu_id:snack,varian_ids:[],qty:1}],37000,32000],
 ] as const){const b=basket(pid,{items});const quote=await call<{id:string;diskon:number;subtotal:number}>('pesan_promo',b);expect(quote.diskon).toBe(5000);expect(quote.subtotal).toBe(normal);expect((await call('matur_internal.buat_transaksi',sale(b,quote.id))).total).toBe(bayar);}
 await expect(call('pesan_promo',basket(pid,{diskon:1000,items:[{menu_id:menu,varian_ids:[],qty:4}]}))).rejects.toThrow(/manual|gabung/i);
});
