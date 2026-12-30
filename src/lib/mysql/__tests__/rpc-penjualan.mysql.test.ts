// Uji pembanding M2 baca: omzet_hari_ini, ringkasan_penjualan, profil_kurang — PostgreSQL (RLS aktif) vs port MySQL,
// untuk SEMUA pengguna uji (setiap peran) + tamu. Butuh sandbox (lihat auth-akses.mysql.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RowDataPacket } from "mysql2/promise";
import { pgSebagai, urut, urutArray, waktuNormal } from "./pembanding";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
process.env.MYSQL_SSL ??= "sandbox";

d("M2 baca: penjualan (PG vs MySQL per pengguna)", async () => {
  const db = await import("../db");
  const rpc = await import("../rpc/penjualan");
  let pengguna: { id: string | null; email: string }[] = [];
  let outlets: (string | null)[] = [];
  beforeAll(async () => {
    db.ambilPool(URL_UJI);
    const [u] = await db.ambilPool().query<RowDataPacket[]>("SELECT id, email FROM akun ORDER BY email");
    pengguna = [...u.map((x) => ({ id: x.id as string, email: x.email as string })), { id: null, email: "(tamu)" }];
    const [o] = await db.ambilPool().query<RowDataPacket[]>("SELECT id FROM outlet ORDER BY nama LIMIT 2");
    outlets = [null, ...o.map((x) => x.id as string)];
  });
  afterAll(async () => { await db.tutupPool(); });

  it("omzet_hari_ini identik untuk setiap pengguna × outlet × mode", async () => {
    let kasus = 0;
    for (const u of pengguna) for (const o of outlets) for (const mode of ["asli", "simulasi"] as const) {
      const [kini, js] = pgSebagai(u.id, `select to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), omzet_hari_ini(${o ? `'${o}'` : "null"}, '${mode}');`);
      const a = JSON.parse(js);
      const b = await db.denganPengguna(u.id, (c) => rpc.omzetHariIni({ c, uid: u.id }, { p_outlet: o, p_mode: mode }, new Date(kini)));
      for (const x of [a, b]) { x.sekarang = waktuNormal(x.sekarang); x.terakhir = waktuNormal(x.terakhir); x.outlet = urutArray(x.outlet, (y: { omzet: number; outlet_id: string }) => `${String(1e12 - y.omzet).padStart(14, "0")}${y.outlet_id}`); }
      expect(urut(b), `${u.email} outlet=${o} mode=${mode}`).toEqual(urut(a));
      kasus++;
    }
    expect(kasus).toBe(pengguna.length * outlets.length * 2);
  }, 120_000);

  it("ringkasan_penjualan identik untuk setiap pengguna × outlet × rentang", async () => {
    const rentang = [["2026-11-25", "2026-12-31"], ["2026-12-01", "2026-12-01"], ["2026-12-29", "2026-12-31"]];
    for (const u of pengguna) for (const o of outlets) for (const [dari, sampai] of rentang) {
      const [js] = pgSebagai(u.id, `select ringkasan_penjualan(${o ? `'${o}'` : "null"}, '${dari}', '${sampai}', 'asli');`);
      const a = JSON.parse(js);
      const b = await db.denganPengguna(u.id, (c) => rpc.ringkasanPenjualan({ c, uid: u.id }, { p_outlet: o, p_dari: dari, p_sampai: sampai }));
      for (const x of [a, b]) {
        x.jam = urutArray(x.jam, (y: { dow: number; jam: number }) => `${y.dow}-${String(y.jam).padStart(2, "0")}`); // jsonb_agg tanpa ORDER di aslinya
        for (const kunci of ["harian", "kanal", "menu", "kategori", "outlet"]) x[kunci] = urutArray(x[kunci], (y: Record<string, unknown>) => JSON.stringify(urut(y))); // seri nilai urut
      }
      expect(urut(b), `${u.email} outlet=${o} ${dari}..${sampai}`).toEqual(urut(a));
    }
  }, 300_000);

  it("profil_kurang identik untuk setiap pengguna", async () => {
    for (const u of pengguna.filter((x) => x.id)) {
      const [txt] = pgSebagai(null, `select to_json(profil_kurang('${u.id}'));`, { superuser: true });
      const b = await db.denganPengguna(null, (c) => rpc.profilKurang({ c, uid: null }, { p_uid: u.id! }));
      expect(b, u.email).toEqual(JSON.parse(txt));
    }
  });
});
