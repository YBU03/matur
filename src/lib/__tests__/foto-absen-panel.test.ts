// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  FotoAbsenPanel,
  type DaftarFoto,
} from "@/app/(app)/pengaturan/foto-absen/panel";
const api = vi.hoisted(() => ({
  confirm: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/components/dialog-tanya", () => ({ tanya: api.confirm }));
vi.mock("@/lib/foto-absen-actions", () => ({ hapusFotoAbsen: api.remove }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: api.refresh }),
}));
let host: HTMLDivElement, root: Root;
const data: DaftarFoto = {
  jumlah: 483,
  bytes: 123000,
  files: [
    {
      path: "one",
      nama: "Staf",
      outlet: "Uji",
      created_at: "2026-11-01T00:00:00Z",
      bytes: 1000,
    },
  ],
  riwayat: [],
};
beforeEach(async () => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  api.confirm.mockResolvedValue(true);
  api.remove.mockResolvedValue({ jumlah: 1 });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      createElement(FotoAbsenPanel, {
        data,
        dari: "2026-11-01",
        sampai: "2026-11-30",
      }),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const click = async (text: string) =>
  act(async () =>
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === text)!
      .click(),
  );
it("cancelling confirmation never calls delete action", async () => {
  api.confirm.mockResolvedValue(false);
  await click("Hapus");
  expect(api.remove).not.toHaveBeenCalled();
});
it("deletes only the displayed IDs with count and permanent-loss warning, never undisplayed photos", async () => {
  await click("Hapus 1 foto dalam daftar");
  expect(api.confirm.mock.calls[0][0]).toContain("Hapus permanen 1 foto");
  expect(api.confirm.mock.calls[0][0]).toContain(
    "Catatan absensi, jam dan lokasi tetap disimpan",
  );
  expect(api.remove).toHaveBeenCalledExactlyOnceWith(["one"]);
  expect(host.querySelector('[role="status"]')?.textContent).toContain(
    "1 foto berhasil",
  );
});
it("shows storage failure without pretending deletion succeeded", async () => {
  api.remove.mockResolvedValue({ error: "Foto belum dapat dihapus" });
  await click("Hapus");
  expect(host.querySelector('[role="status"]')?.textContent).toContain(
    "belum dapat",
  );
});
