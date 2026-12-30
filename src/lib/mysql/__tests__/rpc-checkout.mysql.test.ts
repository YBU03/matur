// Uji pembanding M2 tulis: buat_transaksi (checkout POS tablet) PostgreSQL vs port MySQL.
// Tiap skenario dijalankan di kedua database dari keadaan yang sama lalu DI-ROLLBACK. Dibandingkan: hasil RPC / pesan galat,
// baris transaksi, item, pembayaran, stok outlet, mutasi stok & log baru. Kolom yang memang acak/berbasis waktu diabaikan.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RowDataPacket } from "mysql2/promise";
import { pgGalat, pgSebagai, urut } from "./pembanding";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
process.env.MYSQL_SSL ??= "sandbox";

type Json = Record<string, unknown>;
const angka = (v: unknown) => (v == null ? null : Number(v));

d("M2 tulis: checkout POS tablet (PG vs MySQL)", async () => {
  const db = await import("../db");
  const pos = await import("../rpc/pos-checkout");
  let tab = "", outlet = "", sesi = "", izin = "";
  const menu: { id: string; extra: string | null; lain: string | null }[] = [];
  let menuLuar = "";

  beforeAll(async () => {
    db.ambilPool(URL_UJI);
    const p = db.ambilPool();
    tab = ((await p.query<RowDataPacket[]>("SELECT id FROM pengguna WHERE email = 'tablet@uji.lokal'"))[0][0].id) as string;
    outlet = ((await p.query<RowDataPacket[]>("SELECT outlet_id FROM penugasan WHERE pengguna_id = ? AND peran = 'tablet'", [tab]))[0][0].outlet_id) as string;
    const s = (await p.query<RowDataPacket[]>("SELECT s.id sesi, i.id izin FROM sesi_kas s JOIN matur_internal__pos_izin i ON i.sesi_id = s.id WHERE s.outlet_id = ? AND s.pos_tim AND s.ditutup_at IS NULL ORDER BY i.mulai_at DESC LIMIT 1", [outlet]))[0][0];
    sesi = s.sesi; izin = s.izin;
    const kat = await db.denganPengguna(tab, (c) => pos.katalogPos({ c, uid: tab }, outlet));
    const ids = Object.keys(kat!.menu).sort().slice(0, 4);
    for (const id of ids) {
      const [v] = await p.query<RowDataPacket[]>("SELECT id, nama FROM varian WHERE menu_id = ? AND deleted_at IS NULL ORDER BY nama", [id]);
      menu.push({ id, extra: (v.find((x) => x.nama === "Extra Shot")?.id as string) ?? null, lain: (v.find((x) => x.nama !== "Extra Shot")?.id as string) ?? null });
    }
    menuLuar = ((await p.query<RowDataPacket[]>("SELECT id FROM menu WHERE outlet_id IS NOT NULL OR deleted_at IS NOT NULL LIMIT 1"))[0][0]?.id as string) ?? "00000000-0000-0000-0000-000000000000";
  });
  afterAll(async () => { await db.tutupPool(); });

  const dasar = (x: Json): Json => ({ outlet_id: outlet, sesi_id: sesi, izin_id: izin, device_token: "rahasia-uji", pos_token: "token-uji", kanal: "langsung", tipe: "dine_in", ...x });
  const uid = () => crypto.randomUUID();

  const KEADAAN_PG = (client: string) => `select json_build_object(
    'hasil', current_setting('uji.hasil', true)::jsonb,
    'trx', (select json_build_object('nomor',nomor,'kanal',kanal,'tipe',tipe,'pelanggan',pelanggan,'meja',meja,'catatan',catatan,'subtotal',subtotal,'diskon',diskon,'total',total,'hpp',hpp_teoritis,'status',status,'operator',operator_id,'hash',pos_payload_hash,'offline',sinkron_offline,'sesi',sesi_kas_id) from transaksi where client_id='${client}'),
    'item', (select coalesce(json_agg(json_build_object('menu',i.menu_id,'varian',to_json(i.varian_ids),'nama',i.nama,'qty',i.qty,'harga',i.harga,'hpp',i.hpp_teoritis,'catatan',i.catatan) order by i.nama, i.qty),'[]') from item_transaksi i join transaksi t on t.id=i.transaksi_id where t.client_id='${client}'),
    'bayar', (select coalesce(json_agg(json_build_object('metode',p.metode,'nominal',p.nominal,'diterima',p.diterima) order by p.metode, p.nominal),'[]') from pembayaran p join transaksi t on t.id=p.transaksi_id where t.client_id='${client}'),
    'mutasi', (select coalesce(json_agg(json_build_object('bahan',m.bahan_id,'jumlah',m.jumlah::float8,'jenis',m.jenis,'ket',m.keterangan,'oleh',m.dibuat_oleh) order by m.bahan_id),'[]') from mutasi_stok m join transaksi t on t.id=m.ref_id where t.client_id='${client}'),
    'stok', (select coalesce(json_agg(json_build_object('bahan',bahan_id,'jumlah',jumlah::float8) order by bahan_id),'[]') from stok where outlet_id='${outlet}' and mode='asli'),
    'log', (select coalesce(json_agg(json_build_object('aksi',aksi,'entitas',entitas) order by aksi, entitas),'[]') from log_aktivitas where waktu >= now() and entitas in ('stok','pesanan_draft','sesi_kas'))
  );`;

  async function jalankanMy(p: Json): Promise<Json> {
    return db.denganPengguna(tab, async (c) => {
      await c.beginTransaction();
      const sekarang = new Date();
      const mulaiLog = new Date(sekarang.getTime() - 1).toISOString().replace("T", " ").replace("Z", "");
      try {
        const hasil = await pos.buatTransaksi({ c, uid: tab, sekarang }, p);
        const client = String(p.client_id);
        const [[t]] = await c.query<RowDataPacket[]>("SELECT nomor,kanal,tipe,pelanggan,meja,catatan,subtotal,diskon,total,hpp_teoritis hpp,status,operator_id operator,pos_payload_hash hash,sinkron_offline offline,sesi_kas_id sesi FROM transaksi WHERE client_id = ?", [client]);
        const [item] = await c.query<RowDataPacket[]>("SELECT i.menu_id menu, i.varian_ids varian, i.nama, i.qty, i.harga, i.hpp_teoritis hpp, i.catatan FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id WHERE t.client_id = ?", [client]);
        const [bayar] = await c.query<RowDataPacket[]>("SELECT metode, nominal, diterima FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id WHERE t.client_id = ?", [client]);
        const [mutasi] = await c.query<RowDataPacket[]>("SELECT m.bahan_id bahan, m.jumlah, m.jenis, m.keterangan ket, m.dibuat_oleh oleh FROM mutasi_stok m JOIN transaksi t ON t.id = m.ref_id WHERE t.client_id = ? ORDER BY m.bahan_id", [client]);
        const [stok] = await c.query<RowDataPacket[]>("SELECT bahan_id bahan, jumlah FROM stok WHERE outlet_id = ? AND mode = 'asli' ORDER BY bahan_id", [outlet]);
        const [log] = await c.query<RowDataPacket[]>("SELECT aksi, entitas FROM log_aktivitas WHERE waktu >= ? AND entitas IN ('stok','pesanan_draft','sesi_kas') ORDER BY aksi, entitas", [mulaiLog]);
        return { hasil, trx: t, item, bayar, mutasi, stok, log };
      } finally { await c.rollback(); }
    });
  }

  const normal = (x: Json) => {
    const t = x.trx as Json | null;
    const h = x.hasil as Json | null;
    return urut({
      hasil: h && { ...h, id: undefined },
      trx: t && { ...t, subtotal: angka(t.subtotal), diskon: angka(t.diskon), total: angka(t.total), hpp: angka(t.hpp), nomor: angka(t.nomor), offline: Boolean(Number(t.offline) || t.offline === true) },
      item: ((x.item as Json[]) ?? []).map((i): Json => ({ ...i, varian: typeof i.varian === "string" ? JSON.parse(i.varian) : i.varian, qty: angka(i.qty), harga: angka(i.harga), hpp: angka(i.hpp) })).sort((a, b) => (String(a.nama) + a.qty < String(b.nama) + b.qty ? -1 : 1)),
      bayar: ((x.bayar as Json[]) ?? []).map((b): Json => ({ ...b, nominal: angka(b.nominal), diterima: angka(b.diterima) })).sort((a, b) => (String(a.metode) + a.nominal < String(b.metode) + b.nominal ? -1 : 1)),
      mutasi: ((x.mutasi as Json[]) ?? []).map((m) => ({ ...m, jumlah: Math.round(Number(m.jumlah) * 1e6) / 1e6 })),
      stok: ((x.stok as Json[]) ?? []).map((s) => ({ ...s, jumlah: Math.round(Number(s.jumlah) * 1e6) / 1e6 })),
      log: x.log,
    });
  };

  const sukses: string[] = [];
  async function banding(nama: string, p: Json) {
    const sqlP = `'${JSON.stringify(p).replace(/'/g, "''")}'::jsonb`;
    const galatPg = pgGalat(tab, `select set_config('uji.hasil', buat_transaksi(${sqlP})::text, true);`);
    if (galatPg) {
      let galatMy: string | null = null;
      try { await jalankanMy(p); } catch (e) { galatMy = (e as Error).message; }
      expect(galatMy, `${nama}: PG galat "${galatPg}"`).toBe(galatPg);
      return;
    }
    const [js] = pgSebagai(tab, `select set_config('uji.hasil', buat_transaksi(${sqlP})::text, true) \\g /dev/null\nreset role;\n${KEADAAN_PG(String(p.client_id))}`);
    const a = normal(JSON.parse(js));
    const b = normal(await jalankanMy(p));
    expect(b, nama).toEqual(a);
    expect((a as Json).item, nama).not.toEqual([]);
    sukses.push(nama);
  }

  it("tunai satu item + kembalian", async () => {
    await banding("tunai", dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 2 }], metode: "tunai", diterima: 100000, pelanggan: "Budi “B” 🍵", catatan: "less ice" }));
  });
  it("beberapa item + varian + Extra Shot ×2 + catatan item", async () => {
    const v = menu.find((m) => m.extra) ?? menu[0];
    await banding("varian", dasar({ client_id: uid(), items: [
      { menu_id: v.id, qty: 1, varian_ids: v.extra ? [v.extra, v.extra] : [] , catatan: "panas" },
      { menu_id: menu[1].id, qty: 3, varian_ids: menu[1].lain ? [menu[1].lain] : [] },
    ], metode: "qris" }));
  });
  it("split pembayaran tunai + qris", async () => {
    const harga = 1; // nominal dihitung dari subtotal PG: pakai satu item & bagi dua
    void harga;
    const client = uid();
    const p0 = dasar({ client_id: client, items: [{ menu_id: menu[2].id, qty: 2 }], metode: "tunai" });
    const [js] = pgSebagai(tab, `select buat_transaksi('${JSON.stringify(p0)}'::jsonb);`);
    const total = JSON.parse(js).total as number;
    await banding("split", dasar({ client_id: uid(), items: [{ menu_id: menu[2].id, qty: 2 }], pembayaran: [{ metode: "tunai", nominal: total - 10000, diterima: total }, { metode: "qris", nominal: 10000 }] }));
  });
  it("kanal ojol memakai harga ojol", async () => {
    await banding("ojol", dasar({ client_id: uid(), kanal: "gofood", tipe: "take_away", items: [{ menu_id: menu[0].id, qty: 1 }, { menu_id: menu[3].id, qty: 2 }], metode: "gofood" }));
  });
  it("diskon dalam batas & diskon di atas batas tanpa SPV (galat)", async () => {
    await banding("diskon kecil", dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 4 }], diskon: 1000, metode: "tunai", diterima: 500000 }));
    await banding("diskon besar", dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 1 }], diskon: 9000, metode: "tunai", diterima: 500000 }));
  });
  it("galat validasi: keranjang kosong, menu luar katalog, qty 0, uang kurang, nominal tidak cocok, perangkat salah", async () => {
    await banding("kosong", dasar({ client_id: uid(), items: [], metode: "tunai" }));
    await banding("luar katalog", dasar({ client_id: uid(), items: [{ menu_id: menuLuar, qty: 1 }], metode: "tunai" }));
    await banding("qty 0", dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 0 }], metode: "tunai" }));
    await banding("uang kurang", dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 1 }], metode: "tunai", diterima: 1 }));
    await banding("nominal beda", dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 1 }], pembayaran: [{ metode: "qris", nominal: 1 }] }));
    await banding("perangkat salah", dasar({ client_id: uid(), device_token: "salah", items: [{ menu_id: menu[0].id, qty: 1 }], metode: "tunai" }));
    await banding("Extra Shot non-extra berulang", dasar({ client_id: uid(), items: [{ menu_id: menu[1].id, qty: 1, varian_ids: menu[1].lain ? [menu[1].lain, menu[1].lain] : ["x"] }], metode: "tunai" }));
  });
  it("hash payload (retry transaksi era Supabase tetap dikenali) identik", async () => {
    const p = dasar({ client_id: uid(), items: [{ menu_id: menu[0].id, qty: 1, varian_ids: [] }], metode: "tunai", diterima: 50000, meja: "7" });
    const [js] = pgSebagai(tab, `select buat_transaksi('${JSON.stringify(p)}'::jsonb) \\g /dev/null\nreset role;\nselect pos_payload_hash from transaksi where client_id='${p.client_id}';`);
    const my = await jalankanMy(p);
    expect((my.trx as Json).hash).toBe(js);
  });
  it("skenario sukses benar-benar membuat transaksi di kedua sisi", () => {
    expect(sukses.sort()).toEqual(["diskon kecil", "ojol", "split", "tunai", "varian"]);
  });
});
