// Uji pembanding M3b: cek_resep_menu, analisis_menu_jam, persediaan_bulanan.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const B1 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e", B2 = "cc5d622b-5b12-4901-a634-48f5edf8f8c8", B3 = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0")); },
  };
}

d("M3b: cek resep, analisis menu jam, persediaan bulanan (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("cek resep menu", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture([
      `update bahan set harga_pokok = 50, harga_beli = 1000, konversi = 100 where id = '${B1}'`, `update bahan set satuan_pakai = 'pcs', harga_pokok = 1 where id = '${B2}'`,
      `update resep set takaran = 0.01 where id = (select id from (select id from resep where bahan_id = '${B2}' and deleted_at is null order by id limit 1) x)`,
      `update bahan set deleted_at = now() where id = '${B3}'`,
      `update menu set titipan = true, harga_titip = 0 where id = '${M1}'`,
    ]);
    const cek = (o: string | null, h: number | null) => [`select cek_resep_menu(${lit(o)}::uuid, ${lit(h)}::int)`, (k: Konteks) => R.panggilRpc(k, "cek_resep_menu", { p_outlet: o, p_hari: h })] as const;
    await banding("cek owner semua", "owner", ...cek(null, 400), { ...fx, harusOk: true });
    await banding("cek spv outlet", "spv", ...cek(o1, null), { ...fx, harusOk: true });
    await banding("cek spv semua", "spv", ...cek(null, 7), fx);
    await banding("cek kasir outlet lain", "kasir1", ...cek(o2, 7), fx);
    await banding("cek finance", "finance", ...cek(null, 0), { ...fx, harusOk: true });
  });

  it("analisis menu jam", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const an = (p: unknown) => [`select analisis_menu_jam(${lit(p)})`, (k: Konteks) => R.panggilRpc(k, "analisis_menu_jam", { p })] as const;
    const fx = fixture([`update outlet set tampil_dashboard_pos = true`]);
    // hari_jam: jsonb_agg tanpa ORDER BY di PostgreSQL → urutkan sebelum dibandingkan
    const urut = (v: unknown) => { const x = v as { hari_jam?: { hari: number; jam: number }[] }; x.hari_jam?.sort((a, b) => a.hari - b.hari || a.jam - b.jam); return x; };
    const ok = { ...fx, harusOk: true, hasil: urut };
    await banding("analisis owner", "owner", ...an({ dari: "2026-11-01", sampai: "2027-01-31" }), ok);
    await banding("analisis menu", "owner", ...an({ dari: "2026-12-01", sampai: "2026-12-31", menu_ids: [M1, "e1d7a4d1-bfd8-4ff7-860b-a2bafd3f29ab"], outlet_ids: [o1] }), ok);
    await banding("analisis kanal", "marketing", ...an({ dari: "2026-12-01", sampai: "2026-12-31", kanal: "langsung" }), ok);
    await banding("analisis hrd", "hrd", ...an({ dari: "2026-12-29", sampai: "2026-12-31", outlet_ids: [o2] }), ok);
    await banding("analisis periode panjang", "owner", ...an({ dari: "2025-01-01", sampai: "2026-12-31" }), fx);
    await banding("analisis tanpa periode", "owner", ...an({}), fx);
    await banding("analisis kasir", "kasir1", ...an({ dari: "2026-12-01", sampai: "2026-12-31" }), fx);
    await banding("analisis outlet asing", "owner", ...an({ dari: "2026-12-01", sampai: "2026-12-31", outlet_ids: ["0d000000-0000-4000-8000-000000000901"] }), fx);
  });

  it("persediaan bulanan", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const ps = (o: string, p: string) => [`select persediaan_bulanan(${lit(o)}::uuid, ${lit(p)}::date)`, (k: Konteks) => R.panggilRpc(k, "persediaan_bulanan", { p_outlet: o, p_periode: p })] as const;
    const fx = fixture([
      `update bahan set harga_beli = 1200, konversi = 1000 where id = '${B1}'`, `update bahan set harga_jual_gudang = 333 where id = '${B2}'`,
      `insert into opname(id, mode, outlet_id, tanggal, total_nilai, dibuat_oleh, created_at) values ('0d000000-0000-4000-8000-000000000a01', 'asli', '${o2}', '2026-12-10', 777000, '${id.spv}', '2026-12-10 05:00:00')`,
      `insert into penutupan_bulan(outlet_id, mode, periode, persediaan_akhir) values ('${o2}', 'asli', '2026-10-01', 123456)`,
    ]);
    const ok = { ...fx, harusOk: true };
    await banding("persediaan des o1", "finance", ...ps(o1, "2026-12-15"), ok);
    await banding("persediaan des o2", "owner", ...ps(o2, "2026-12-01"), ok);
    await banding("persediaan nov o1 (terbit)", "hrd", ...ps(o1, "2026-11-20"), ok);
    await banding("persediaan jan o2", "spv", ...ps(o2, "2027-01-05"), ok);
    await banding("persediaan okt o2", "gudang", ...ps(o2, "2026-10-05"), ok);
    await banding("persediaan kasir", "kasir1", ...ps(o1, "2026-12-01"), fx);
  });
});
