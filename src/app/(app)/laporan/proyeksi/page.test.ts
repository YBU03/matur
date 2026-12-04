import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  role: "finance",
  snapshot: { sumber_excel: { versi: 1 } } as Record<string, unknown> | null,
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ getSession: async () => ({ active: { role: state.role } }) }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ from: state.from, rpc: state.rpc }) }));
vi.mock("@/lib/sewa-perjanjian", () => ({ sewaBulananLaporan: vi.fn() }));
vi.mock("./proyeksi-form", () => ({ ProyeksiForm: () => null }));
vi.mock("../pratinjau-laporan", () => ({ PratinjauLaporan: () => null }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
import Page from "./page";
import { PratinjauLaporan } from "../pratinjau-laporan";
beforeEach(() => {
  vi.clearAllMocks();
  state.role = "finance";
  state.snapshot = { sumber_excel: { versi: 1 } };
  state.rpc.mockResolvedValue({ data: null, error: null });
  state.from.mockImplementation((table: string) => {
    const result = { data: table === "outlet" ? [{ id: "outlet-a", nama: "Outlet A" }]
      : table === "laporan_internal" ? { snapshot: state.snapshot }
      : table === "laporan_bulanan" || table === "kategori_biaya" ? [] : null, error: null };
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "is", "order", "lt", "limit", "maybeSingle"])
      chain[method] = () => chain;
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  });
});
const request = () => Page({ searchParams: Promise.resolve({ outlet: "outlet-a", bulan: "2026-10" }) });
it("Finance opens an imported snapshot even when live projection is unavailable", async () => {
  const page = await request();
  expect(page.type).toBe(PratinjauLaporan);
  expect(page.props.l).toBe(state.snapshot);
  expect(state.rpc.mock.calls.some(([name]) => name === "proyeksi_laporan")).toBe(false);
});
it("live reports fail visibly instead of presenting an empty projection", async () => {
  state.snapshot = null;
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(request()).rejects.toThrow("Perhitungan laporan belum dapat dimuat");
    expect(state.rpc).toHaveBeenCalledWith("proyeksi_laporan", {
      p_outlet: "outlet-a", p_periode: "2026-10-01", p_mode: "asli",
    });
  } finally { log.mockRestore(); }
});
it("keeps internal reports restricted to the existing roles", async () => {
  state.role = "mitra";
  await expect(request()).rejects.toThrow("NOT_FOUND");
  expect(state.from).not.toHaveBeenCalled();
});
