// @vitest-environment happy-dom
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { FotoAbsenPanel } from "../../app/(app)/pengaturan/foto-absen/panel";
const mocks = vi.hoisted(() => ({
  hapus: vi.fn(),
  tanya: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));
vi.mock("@/components/dialog-tanya", () => ({ tanya: mocks.tanya }));
vi.mock("@/lib/foto-absen-actions", () => ({
  hapusFotoAbsen: mocks.hapus,
  lihatFotoAbsen: vi.fn(),
}));
let root: Root, host: HTMLDivElement;
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
function mount() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      createElement(FotoAbsenPanel, {
        dari: "2026-11-01",
        sampai: "2026-11-30",
        data: {
          jumlah: 200,
          bytes: 999999,
          riwayat: [],
          files: [
            {
              path: "a",
              created_at: "2026-11-01T00:00:00Z",
              bytes: 1048576,
              nama: "A",
              outlet: "UHB",
            },
            {
              path: "b",
              created_at: "2026-11-02T00:00:00Z",
              bytes: 1048576,
              nama: "B",
              outlet: "Kominot",
            },
          ],
        },
      }),
    ),
  );
}
afterEach(() => {
  if (root) act(() => root.unmount());
  host?.remove();
  vi.clearAllMocks();
});
const boxes = () => [
  ...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
];
const button = () =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    b.textContent?.includes("Hapus terpilih"),
  )!;
it("bulk deletion starts disabled, sends only selected file, clears selection on success", async () => {
  mocks.tanya.mockResolvedValue(true);
  mocks.hapus.mockResolvedValue({ jumlah: 1 });
  mount();
  expect(button().disabled).toBe(true);
  act(() => boxes()[1].click());
  expect(button().textContent).toContain("(1)");
  expect(boxes()[0].indeterminate).toBe(true);
  await act(async () => button().click());
  expect(mocks.hapus).toHaveBeenCalledWith(["a"]);
  expect(mocks.tanya.mock.calls[0][0]).toContain("1 MB");
  expect(mocks.refresh).toHaveBeenCalledOnce();
  expect(button().disabled).toBe(true);
});
it("select all affects loaded page only and cancellation never deletes", async () => {
  mocks.tanya.mockResolvedValue(false);
  mount();
  act(() => boxes()[0].click());
  expect(button().textContent).toContain("(2)");
  expect(boxes().every((b) => b.checked)).toBe(true);
  await act(async () => button().click());
  expect(mocks.hapus).not.toHaveBeenCalled();
  expect(button().disabled).toBe(false);
  act(() =>
    [...host.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent === "Batalkan pilihan")!
      .click(),
  );
  expect(button().disabled).toBe(true);
});
