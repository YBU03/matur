// Uji pembanding M2 batch F: pantau_pos, pantau_pos_periode, rekap_setoran (definisi produksi, hari operasional).
import { afterAll, beforeAll, describe, it } from "vitest";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 180000;
type J = Record<string, unknown>;
/** Urutan seri dengan nilai kunci sama tidak ditentukan di PostgreSQL → urutkan penuh sebelum dibandingkan. */
const normal = (h: unknown) => {
  if (!h || typeof h !== "object" || !("jam" in (h as J))) return h;
  const x = h as Record<string, J[]>;
  const s = (a: J[]) => [...a].map((v) => JSON.stringify(v)).sort();
  return { ...x, harian: s(x.harian), kanal: s(x.kanal), jam: s(x.jam), menu: s(x.menu), outlet: s(x.outlet) };
};

d("M2 batch F: pantau & setoran (PG vs MySQL)", async () => {
  const PN = await import("../rpc/pantau");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("pantau_pos", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const pp = (o: string | null, dari: string, sampai: string) => [`select pantau_pos(${lit(o)}, ${lit(dari)}, ${lit(sampai)})`, (k: Konteks) => PN.pantauPos(k, { p_outlet: o, p_dari: dari, p_sampai: sampai })] as const;
    for (const s of ["owner", "pemantau", "marketing"]) {
      await banding(`pantau semua ${s}`, s, ...pp(null, "2026-11-01", "2026-12-31"), { hasil: normal, harusOk: true });
      await banding(`pantau o1 ${s}`, s, ...pp(o1, "2026-12-01", "2026-12-31"), { hasil: normal });
    }
    await banding("pantau o2 tersembunyi", "owner", ...pp(o2, "2026-12-01", "2026-12-31"), { hasil: normal, pg: `update outlet set tampil_dashboard_pos = false where id = '${o2}'`, my: async (c) => { await c.query("UPDATE outlet SET tampil_dashboard_pos = FALSE WHERE id = ?", [o2]); } });
    await banding("pantau sebelum tutup buku", "owner", ...pp(null, "2026-10-01", "2026-11-05"), { hasil: normal });
    await banding("pantau kasir ditolak", "kasir1", ...pp(null, "2026-12-01", "2026-12-31"));
    await banding("pantau > 400 hari", "owner", ...pp(null, "2025-01-01", "2026-12-31"));
  });

  it("pantau_pos_periode", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const pp = (o: string | null) => [`select pantau_pos_periode(${lit(o)})`, (k: Konteks) => PN.pantauPosPeriode(k, { p_outlet: o })] as const;
    for (const s of ["owner", "pemantau", "marketing"]) await banding(`periode ${s}`, s, ...pp(null), { harusOk: true });
    await banding("periode o1", "owner", ...pp(o1), { harusOk: true });
    await banding("periode kasir ditolak", "kasir1", ...pp(null));
  });

  it("rekap_setoran", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const rs = (o: string | null, dari: string | null, sampai: string | null) => [`select rekap_setoran(${lit(o)}, ${lit(dari)}, ${lit(sampai)})`, (k: Konteks) => PN.rekapSetoran(k, { p_outlet: o, p_dari: dari, p_sampai: sampai })] as const;
    for (const s of ["owner", "finance", "kasir1", "spv"]) await banding(`setoran o1 ${s}`, s, ...rs(o1, "2026-11-25", "2026-12-31"), { harusOk: true });
    await banding("setoran o2", "kasir2", ...rs(o2, "2026-10-20", "2026-12-31"), { harusOk: true });
    await banding("setoran kasir outlet lain", "kasir2", ...rs(o1, "2026-12-01", "2026-12-31"));
    await banding("setoran > 93 hari", "owner", ...rs(o1, "2026-01-01", "2026-12-31"));
    await banding("setoran tanpa tanggal", "owner", ...rs(o1, null, "2026-12-31"));
  });
});
