import { expect, it, vi, beforeEach } from "vitest";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  signed: vi.fn(),
  from: vi.fn(),
  db: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ getSession: mocks.session }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: mocks.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { lihatFotoAbsen } from "../foto-absen-actions";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockReturnValue({ createSignedUrl: mocks.signed });
  mocks.db.mockResolvedValue({ storage: { from: mocks.from } });
});
it("denies photo access before contacting storage for non-admin roles", async () => {
  mocks.session.mockResolvedValue({ active: { role: "finance" } });
  expect(await lihatFotoAbsen("photo.jpg")).toEqual({
    error: "Tidak diizinkan",
  });
  expect(mocks.db).not.toHaveBeenCalled();
});
it("admin receives only a short-lived link from the attendance bucket", async () => {
  mocks.session.mockResolvedValue({ active: { role: "owner" } });
  mocks.signed.mockResolvedValue({
    data: { signedUrl: "https://example.test/private-photo" },
    error: null,
  });
  expect(await lihatFotoAbsen("staff/masuk.jpg")).toEqual({
    url: "https://example.test/private-photo",
  });
  expect(mocks.from).toHaveBeenCalledWith("absensi");
  expect(mocks.signed).toHaveBeenCalledWith("staff/masuk.jpg", 60);
});
it("rejects traversal and reports missing photos without leaking storage errors", async () => {
  mocks.session.mockResolvedValue({ active: { role: "admin_pusat" } });
  expect(await lihatFotoAbsen("../nota/file")).toEqual({
    error: "Foto tidak valid",
  });
  expect(mocks.db).not.toHaveBeenCalled();
  mocks.signed.mockResolvedValue({
    data: null,
    error: { message: "private storage internals" },
  });
  expect(await lihatFotoAbsen("missing.jpg")).toEqual({
    error: "Foto tidak tersedia atau sudah dibersihkan.",
  });
});
