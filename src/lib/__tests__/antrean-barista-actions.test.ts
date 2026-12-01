import { it, expect, vi, beforeEach } from "vitest";
const api = vi.hoisted(() => ({ session: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/session", () => ({ getSession: api.session }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: api.db }));
import { muatAntreanBarista } from "@/lib/antrean-barista-actions";
beforeEach(() => {
  vi.clearAllMocks();
});
it("denies absent sessions, wrong roles, and a stale tab for a different outlet before querying", async () => {
  for (const active of [
    null,
    { role: "finance", outletId: "o1" },
    { role: "tablet", outletId: "o2" },
  ]) {
    api.session.mockResolvedValue({ active });
    expect((await muatAntreanBarista("o1")).error).toBeTruthy();
  }
  expect(api.db).not.toHaveBeenCalled();
});
it("reads only paid real active orders in the session outlet and retains failure as an error", async () => {
  const q: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const name of ["select", "eq", "neq", "gte"]) q[name] = vi.fn(() => q);
  q.order = vi.fn(async () => ({ data: null, error: { message: "timeout" } }));
  api.session.mockResolvedValue({ active: { role: "tablet", outletId: "o1" } });
  api.db.mockResolvedValue({ from: () => q });
  const r = await muatAntreanBarista("o1");
  expect(q.eq.mock.calls).toEqual([
    ["outlet_id", "o1"],
    ["status", "lunas"],
    ["mode", "asli"],
  ]);
  expect(q.neq).toHaveBeenCalledWith("status_pesanan", "diambil");
  expect(r.orders).toBeUndefined();
  expect(r.error).toBeTruthy();
});
