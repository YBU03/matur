import { expect, it, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";
import { Komparasi } from "@/app/(app)/dashboard-pos/komparasi";
import { KomparasiResmi } from "@/app/(app)/dashboard-pos/komparasi-resmi";
const api = vi.hoisted(() => ({
  rpc: vi.fn(),
  rows: [] as unknown[],
  error: null as { message: string } | null,
}));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    rpc: api.rpc,
    from: () => {
      const q: Record<string, unknown> = {};
      for (const k of ["select", "in", "eq", "is", "not", "gte"])
        q[k] = () => q;
      q.lte = async () => ({ data: api.rows, error: api.error });
      return q;
    },
  }),
}));
const report = (id: string, periode: string, omzet: number) => ({
  id,
  periode,
  outlet_id: "o",
  pendapatan: [{ nama: "Penjualan", jumlah: omzet }],
  diskon: 0,
  persediaan_awal: 0,
  pembelian: 100,
  persediaan_akhir: 0,
  bagi_hasil: [],
  transfer: [],
  beban: [],
  sedekah: 0,
  laba_bersih: 28073805.81,
});
const run = () =>
  Komparasi({
    outlets: [{ id: "o", nama: "Kominot" }],
    mode: "asli",
    sp: {
      km: "periode",
      p: "pilih_bulan",
      pd: "2026-09",
      pb: "pilih_bulan",
      pbd: "2026-10",
    },
  });
function comparison(el: ReactElement) {
  return (el.props as { children: ReactElement[] }).children.find(
    (c) => c?.type === KomparasiResmi,
  )?.props as
    | { a: { omzet: number; laba: number }; b: { omzet: number; laba: number } }
    | undefined;
}
beforeEach(() => {
  vi.clearAllMocks();
  api.error = null;
  api.rows = [];
  api.rpc.mockResolvedValue({
    data: { kpi: { omzet: 70000000, hpp: 1, diskon: 5 } },
    error: null,
  });
});
it("September vs October uses official totals once and never calls POS for covered months", async () => {
  api.rows = [
    report("sep", "2026-09-01", 84802594),
    report("oct", "2026-10-01", 88535871),
  ];
  const c = comparison(await run());
  expect(c?.a.omzet).toBe(84802594);
  expect(c?.b.omzet).toBe(88535871);
  expect(c?.b.laba).toBe(28073805.81);
  expect(api.rpc).not.toHaveBeenCalled();
});
it("mixed official/POS compares only the uncovered month, without assuming POS net profit", async () => {
  api.rows = [report("sep", "2026-09-01", 84802594)];
  const c = comparison(await run());
  expect(c?.b.omzet).toBe(70000000);
  expect(c?.b.laba).toBeNull();
  expect(api.rpc).toHaveBeenCalledExactlyOnceWith("ringkasan_penjualan", {
    p_outlet: "o",
    p_dari: "2026-10-01",
    p_sampai: "2026-10-31",
    p_mode: "asli",
  });
});
it("report read failure stops comparison instead of silently switching to incomplete POS", async () => {
  api.error = { message: "denied" };
  expect(comparison(await run())).toBeUndefined();
  expect(api.rpc).not.toHaveBeenCalled();
});
