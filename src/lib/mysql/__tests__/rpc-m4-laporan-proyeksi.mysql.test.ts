// Uji pembanding M4e: laporan_rincian_halaman, proyeksi_laporan.
import { afterAll, beforeAll, describe, it } from "vitest";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;

d("M4e: rincian halaman & proyeksi (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("laporan_rincian_halaman", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const rh = (j: unknown, o: unknown, da: unknown, sa: unknown, x: Record<string, unknown> = {}) => [
      `select laporan_rincian_halaman(${lit(j)}, ${lit(o)}::uuid, ${lit(da)}::date, ${lit(sa)}::date${x.p_bahan !== undefined ? `, p_bahan => ${lit(x.p_bahan)}::uuid` : ""}${x.p_offset !== undefined ? `, p_offset => ${lit(x.p_offset)}::int` : ""}${x.p_limit !== undefined ? `, p_limit => ${lit(x.p_limit)}::int` : ""}${x.p_sidik !== undefined ? `, p_sidik => ${lit(x.p_sidik)}` : ""})`,
      (k: Konteks) => R.panggilRpc(k, "laporan_rincian_halaman", { p_jenis: j, p_outlet: o, p_dari: da, p_sampai: sa, ...x })] as const;
    await banding("trx o1", "owner", ...rh("transaksi", o1, "2026-11-01", "2026-12-31"), { harusOk: true });
    await banding("trx o1 hal 2", "finance", ...rh("transaksi", o1, "2026-11-01", "2026-12-31", { p_offset: 2, p_limit: 3 }), { harusOk: true });
    await banding("trx o2 spv?", "spv", ...rh("transaksi", o2, "2026-12-01", "2026-12-31"), {});
    await banding("trx o1 spv", "spv", ...rh("transaksi", o1, "2026-12-01", "2026-12-31"), {});
    await banding("trx tanpa outlet", "owner", ...rh("transaksi", null, "2026-12-01", "2026-12-31"), {});
    await banding("mutasi pusat", "gudang", ...rh("mutasi_barang", null, "2026-11-01", "2026-12-31"), { harusOk: true });
    await banding("mutasi o1", "owner", ...rh("mutasi_barang", o1, "2026-11-01", "2026-12-31", { p_limit: 7 }), { harusOk: true });
    await banding("mutasi o1 bahan", "owner", ...rh("mutasi_barang", o1, "2026-11-01", "2026-12-31", { p_bahan: "7f3767ea-7cb3-4abd-8c6f-23c6b400706e" }), { harusOk: true });
    await banding("sidik salah", "owner", ...rh("mutasi_barang", o1, "2026-11-01", "2026-12-31", { p_sidik: "x" }), {});
    await banding("jenis asing", "owner", ...rh("lain", o1, "2026-11-01", "2026-12-31"), {});
    await banding("rentang terbalik", "owner", ...rh("transaksi", o1, "2026-12-31", "2026-12-01"), {});
    await banding("rentang panjang", "owner", ...rh("transaksi", o1, "2025-01-01", "2026-12-31"), {});
    await banding("limit 0", "owner", ...rh("transaksi", o1, "2026-12-01", "2026-12-31", { p_limit: 0 }), {});
    await banding("kasir1", "kasir1", ...rh("transaksi", o1, "2026-12-01", "2026-12-31"), {});
    await banding("mitra pusat", "mitra", ...rh("mutasi_barang", null, "2026-12-01", "2026-12-31"), {});
  });

  it("proyeksi_laporan", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const pr = (o: unknown, p: unknown) => [`select proyeksi_laporan(${lit(o)}::uuid, ${lit(p)}::date)`, (k: Konteks) => R.panggilRpc(k, "proyeksi_laporan", { p_outlet: o, p_periode: p })] as const;
    await banding("proyeksi o1 des", "owner", ...pr(o1, "2026-12-15"), { harusOk: true });
    await banding("proyeksi o1 nov", "finance", ...pr(o1, "2026-11-01"), { harusOk: true });
    await banding("proyeksi o2 des", "finance", ...pr(o2, "2026-12-01"), { harusOk: true });
    await banding("proyeksi o2 mitra2", "mitra2", ...pr(o2, "2026-12-01"), { harusOk: true });
    await banding("proyeksi o1 kasir", "kasir1", ...pr(o1, "2026-12-01"), { harusOk: true });
    await banding("proyeksi o1 marketing", "marketing", ...pr(o1, "2026-12-01"), { harusOk: true });
    await banding("proyeksi o2 gudang", "gudang", ...pr(o2, "2026-12-01"), { harusOk: true });
  });
});
