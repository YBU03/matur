// Uji pembanding M5b-3: waste, lembar bantu, status pesanan, terima pembelian, izin diskon, daftar barang, QRIS demo, push mati.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const DEMO = "dc2f5309-5f4a-4bed-9cb8-3f93c8e2d146";
const MENU = "6378c1af-6718-42a9-98b0-9f0f1e461eec", V1 = "ea26cae6-1714-4f41-ab7c-a19de1b7be81", V2 = "9bf27a67-daba-427b-8352-70cff0fa6818";
const TOKEN = "a".repeat(64), TOKEN2 = "b".repeat(64);

function fixture(sql: string[], pgSaja: string[] = [], mySaja: string[] = []) {
  const my = (s: string) => s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/qris_demo_internal\.pesanan/g, "qris_demo_internal__pesanan");
  return {
    pg: ["set session_replication_role = replica", ...sql, ...pgSaja, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of [...sql.map(my), ...mySaja]) await c.query(s); },
  };
}

d("M5b-3: lain-lain (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${cast[kk]?.endsWith("[]") && Array.isArray(v) ? `array[${v.map((x) => `'${x}'`).join(",")}]::${cast[kk]}` : `${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("waste, lembar bantu, pesanan, pembelian, diskon", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const BAHAN = "9d94ae4d-a1f4-4064-a108-042a0e28694e";
    const ok = { harusOk: true };
    const w = (o: string | null, j: unknown, al: string) => rpc("catat_waste", { p_outlet: o, p_bahan: BAHAN, p_jumlah: j, p_alasan: al }, { p_outlet: "uuid", p_bahan: "uuid", p_jumlah: "numeric" });
    await banding("waste spv", "spv", ...w(o1, "1.25", "  tumpah  "), ok);
    await banding("waste gudang pusat", "gudang", ...w(null, 2, "rusak"), ok);
    await banding("waste nol", "spv", ...w(o1, 0, "x"), {});
    await banding("waste alasan kosong", "spv", ...w(o1, 1, "  "), {});
    await banding("waste kasir", "kasir1", ...w(o1, 1, "x"), {});
    const lb = (o: string, b: string, kol: unknown, isi: unknown, rumus: unknown, v: number | null) => rpc("simpan_lembar_bantu", { p_outlet: o, p_bulan: b, p_kolom: kol, p_isi: isi, p_rumus: rumus, p_versi: v }, { p_outlet: "uuid" });
    await banding("lembar baru", "finance", ...lb(o1, "2026-12", [{ id: "a", judul: "Bantu" }], { "1": { a: 5 } }, { "1": { a: "=B1*2" } }, null), ok);
    const fxL = fixture([`insert into lembar_bantu_harian(outlet_id, bulan, kolom, isi, rumus, versi) values ('${o1}', '2026-11', '[]', '{}', '{}', 3)`]);
    await banding("lembar ubah", "owner", ...lb(o1, "2026-11", null, { x: 1 }, null, 3), { ...fxL, harusOk: true });
    await banding("lembar basi", "owner", ...lb(o1, "2026-11", [], {}, {}, 2), fxL);
    await banding("lembar bulan salah", "owner", ...lb(o1, "2026-1", [], {}, {}, null), {});
    await banding("lembar kolom banyak", "owner", ...lb(o1, "2026-12", [1, 2, 3, 4, 5, 6, 7, 8, 9], {}, {}, null), {});
    await banding("lembar isi bukan objek", "owner", ...lb(o1, "2026-12", [], [], {}, null), {});
    await banding("lembar kasir", "kasir1", ...lb(o1, "2026-12", [], {}, {}, null), {});
    const sp = (t: string, s: string) => rpc("ubah_status_pesanan", { p_id: t, p_status: s }, { p_id: "uuid", p_status: "status_pesanan" });
    await banding("status pesanan", "barista1", ...sp("21a945a2-60fe-453b-a414-3cf57f0bd077", "siap"), ok);
    await banding("status pesanan enum", "barista1", ...sp("21a945a2-60fe-453b-a414-3cf57f0bd077", "selesai"), {});
    await banding("status pesanan hrd", "hrd", ...sp("21a945a2-60fe-453b-a414-3cf57f0bd077", "siap"), {});
    const fxB = fixture([
      `insert into pembelian(id, mode, nomor, status) values ('${ID(1)}', 'asli', 'PB-UJI', 'draft'), ('${ID(2)}', 'asli', 'PB-KOSONG', 'draft')`,
      `insert into item_pembelian(id, pembelian_id, bahan_id, nama, satuan, konversi, qty, harga) values ('${ID(3)}', '${ID(1)}', '${BAHAN}', 'Plastik', 'pak', 12, 2.5, 30001), ('${ID(4)}', '${ID(1)}', 'd835d272-0114-4209-9d07-bff4542585a2', 'Sendok', 'pcs', 0.0001, 3, 0)`,
    ]);
    const tp = (x: string) => rpc("terima_pembelian", { p_id: x }, { p_id: "uuid" });
    await banding("terima pembelian", "gudang", ...tp(ID(1)), { ...fxB, harusOk: true });
    await banding("terima pembelian kosong", "gudang", ...tp(ID(2)), fxB);
    await banding("terima pembelian bukan draft", "owner", ...tp("d9ebfd65-fbbb-439a-98bb-58eb18a2ccc4"), fxB);
    await banding("terima pembelian kasir", "kasir1", ...tp(ID(1)), fxB);
    const dz = (o: string, pct: number | null) => rpc("izinkan_diskon", { p_outlet: o, p_persen: pct }, { p_outlet: "uuid" });
    await banding("diskon spv", "spv", ...dz(o1, 150), { ...ok, hasil: () => null });
    await banding("diskon owner null", "owner", ...dz(o1, null), { ...ok, hasil: () => null });
    await banding("diskon kasir", "kasir1", ...dz(o1, 10), {});
    void id;
  });

  it("daftar barang", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const ok = { harusOk: true };
    const db = (p: unknown) => rpc("daftar_barang_aksi", { p });
    const B = "9d94ae4d-a1f4-4064-a108-042a0e28694e", B2 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e";
    await banding("tambah", "gudang", ...db({ aksi: "tambah", nama: "  Gula Aren  ", satuan: " gram ", urutan: "5", stok_min: "2.5", outlet_ids: [o1, o2] }), { ...ok, hasil: (h) => ({ ...(h as object), id: "x" }) });
    await banding("tambah nama ganda", "owner", ...db({ aksi: "tambah", nama: "PLASTIK", satuan: "pcs" }), {});
    await banding("tambah tanpa satuan", "owner", ...db({ aksi: "tambah", nama: "Baru", satuan: " " }), {});
    await banding("tambah outlet bukan daftar", "owner", ...db({ aksi: "tambah", nama: "Baru", satuan: "pcs", outlet_ids: {} }), {});
    await banding("ubah", "finance", ...db({ aksi: "ubah", id: B, nama: " Plastik Besar ", kategori: "", urutan: 3 }), ok);
    await banding("ubah tanpa nama", "owner", ...db({ aksi: "ubah", id: B, nama: "" }), {});
    await banding("ubah satuan", "owner", ...db({ aksi: "ubah_satuan", id: B2, satuan: " kg ", faktor: "1000" }), ok);
    await banding("ubah satuan beda beli", "owner", ...db({ aksi: "ubah_satuan", id: B, satuan: "lembar", faktor: 0.5 }), { ...ok,
      pg: "update bahan set satuan_beli = 'pak', konversi = 12, harga_pokok = 250.1234 where id = '9d94ae4d-a1f4-4064-a108-042a0e28694e'",
      my: async (c) => { await c.query("update bahan set satuan_beli = 'pak', konversi = 12, harga_pokok = 250.1234 where id = '9d94ae4d-a1f4-4064-a108-042a0e28694e'"); } });
    await banding("ubah satuan faktor nol", "owner", ...db({ aksi: "ubah_satuan", id: B, satuan: "kg", faktor: 0 }), {});
    await banding("hapus dipakai", "owner", ...db({ aksi: "hapus", id: B2 }), ok);
    await banding("hapus bebas", "owner", ...db({ aksi: "hapus", id: B }), { ...ok,
      pg: `delete from mutasi_stok where bahan_id = '${B}'; update stok set jumlah = 0 where bahan_id = '${B}'; update resep set deleted_at = now() where bahan_id = '${B}'`,
      my: async (c) => { await c.query(`delete from mutasi_stok where bahan_id = '${B}'`); await c.query(`update stok set jumlah = 0 where bahan_id = '${B}'`); await c.query(`update resep set deleted_at = now() where bahan_id = '${B}'`); } });
    await banding("pulihkan", "owner", ...db({ aksi: "pulihkan", id: B }), ok);
    await banding("tambah outlet", "owner", ...db({ aksi: "tambah_outlet", id: B, outlet_id: o2 }), ok);
    await banding("tambah outlet spv lain", "spv", ...db({ aksi: "tambah_outlet", id: B, outlet_id: o2 }), {});
    await banding("tidak ditemukan", "owner", ...db({ aksi: "ubah", id: "0e000000-0000-4000-8000-000000000999", nama: "x" }), {});
    await banding("aksi salah", "owner", ...db({ aksi: "x", id: B }), {});
    await banding("aksi kosong", "owner", ...db({}), {});
    await banding("id bukan uuid", "owner", ...db({ aksi: "ubah", id: "abc" }), {});
    await banding("kasir", "kasir1", ...db({ aksi: "pulihkan", id: B }), {});
  });

  it("qris demo & push mati", { timeout: T }, async () => {
    const { banding, id } = u;
    const lalu = "2026-12-01 01:00:00";
    const fx = fixture([
      `insert into outlet(id, nama, qris_mode) values ('${DEMO}', 'Outlet Demo', 'dinamis')`,
    ], [
      `insert into qris_demo_internal.pesanan(id, client_id, nomor, outlet_id, pembuat, token, checkout, lines, subtotal, diskon, total, status, created_at, expires_at) overriding system value values
        ('${ID(10)}', '${ID(11)}', 901, '${DEMO}', '${id.owner}', '${TOKEN}', '{"kanal":"gofood","metode":"qris"}', '[]', 19000, 0, 19000, 'pending', '${lalu}', '2099-01-01 00:00:00'),
        ('${ID(12)}', '${ID(13)}', 902, '${DEMO}', '${id.owner}', '${TOKEN2}', '{"kanal":"langsung"}', '[]', 16000, 0, 16000, 'pending', '${lalu}', '${lalu}')`,
    ], [
      `insert into qris_demo_internal__pesanan(id, client_id, nomor, outlet_id, pembuat, token, checkout, \`lines\`, subtotal, diskon, total, status, created_at, expires_at) values
        ('${ID(10)}', '${ID(11)}', 901, '${DEMO}', '${id.owner}', '${TOKEN}', '{"kanal":"gofood","metode":"qris"}', '[]', 19000, 0, 19000, 'pending', '${lalu}', '2099-01-01 00:00:00'),
        ('${ID(12)}', '${ID(13)}', 902, '${DEMO}', '${id.owner}', '${TOKEN2}', '{"kanal":"langsung"}', '[]', 16000, 0, 16000, 'pending', '${lalu}', '${lalu}')`,
    ]);
    const ok = { ...fx, harusOk: true, abaikan: ["qris_demo_internal__pesanan.token"] };
    const qp = (aksi: string, p: unknown) => rpc("qris_demo_pos", { a: aksi, o: DEMO, p }, { o: "uuid" });
    const buang = (h: unknown) => { const o = { ...(h as Record<string, unknown>) }; delete o.token; delete o.nomor; delete o.id; return o; };
    const p = { client_id: ID(20), metode: "qris", kanal: "gofood", diskon: 1000, items: [{ menu_id: MENU, qty: 2, varian_ids: [V1, V2] }] };
    await banding("demo buat", "owner", ...qp("create", p), { ...ok, hasil: buang });
    await banding("demo buat ulang sama", "owner", ...qp("create", { client_id: ID(11), kanal: "gofood", metode: "qris" }), { ...ok, hasil: buang, pg: fx.pg.replace(`'{"kanal":"gofood","metode":"qris"}'`, `'{"kanal":"gofood","metode":"qris","client_id":"${ID(11)}"}'`), my: async (c) => { await fx.my(c); await c.query(`update qris_demo_internal__pesanan set checkout = '{"kanal":"gofood","metode":"qris","client_id":"${ID(11)}"}' where id = '${ID(10)}'`); } });
    await banding("demo buat ulang beda", "owner", ...qp("create", { ...p, client_id: ID(11) }), fx);
    await banding("demo split", "owner", ...qp("create", { ...p, pembayaran: [] }), fx);
    await banding("demo kanal salah", "owner", ...qp("create", { ...p, kanal: "x" }), fx);
    await banding("demo keranjang kosong", "owner", ...qp("create", { ...p, items: [] }), fx);
    await banding("demo varian ganda", "owner", ...qp("create", { ...p, items: [{ menu_id: MENU, qty: 1, varian_ids: [V1, V1] }] }), fx);
    await banding("demo diskon", "owner", ...qp("create", { ...p, diskon: 99999 }), fx);
    await banding("demo qty", "owner", ...qp("create", { ...p, items: [{ menu_id: MENU, qty: 0 }] }), fx);
    await banding("demo status", "owner", ...qp("status", { id: ID(12) }), fx);
    await banding("demo batal", "owner", ...qp("cancel", { id: ID(10) }), { ...fx, harusOk: true });
    await banding("demo tidak ada", "owner", ...qp("status", { id: ID(99) }), fx);
    await banding("demo aksi", "owner", ...qp("x", {}), fx);
    await banding("demo riwayat", "owner", ...qp("history", {}), fx);
    await banding("demo bukan demo", "kasir1", ...qp("history", {}), fx);
    const pb = (t: string, b: boolean) => rpc("qris_demo_publik", { t, bayar: b });
    await banding("publik lihat", "anon", ...pb(TOKEN, false), fx);
    await banding("publik bayar", "anon", ...pb(TOKEN, true), { ...fx, harusOk: true });
    await banding("publik kedaluwarsa", "anon", ...pb(TOKEN2, true), fx);
    await banding("publik lihat kedaluwarsa", "anon", ...pb(TOKEN2, false), fx);
    await banding("publik token salah", "anon", ...pb("xyz", false), fx);
    await banding("publik tidak ada", "anon", ...pb("c".repeat(64), false), fx);
    const { enkripsi } = await import("../rahasia");
    const fxP = fixture([`insert into push_langganan(id, pengguna_id, endpoint, p256dh, auth) values ('${ID(30)}', '${id.kasir1}', 'https://push.uji/1', 'p', 'a'), ('${ID(31)}', '${id.kasir1}', 'https://push.uji/2', 'p', 'a')`],
      ["select vault.create_secret('rahasia-uji', 'push_secret')"], [`insert into rahasia_app(id, nama, sandi) values ('${ID(32)}', 'push_secret', '${enkripsi("rahasia-uji")}')`]);
    const hm = (s: string, e: string[]) => rpc("hapus_langganan_mati", { p_secret: s, p_endpoints: e }, { p_endpoints: "text[]" });
    await banding("push mati", "anon", ...hm("rahasia-uji", ["https://push.uji/1", "https://tidak.ada"]), { ...fxP, harusOk: true });
    await banding("push mati salah", "anon", ...hm("salah", ["https://push.uji/1"]), fxP);
  });
});
