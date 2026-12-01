// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KomparasiFilter } from "@/app/(app)/dashboard-pos/komparasi-filter";
const api = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: api.push }),
  useSearchParams: () => new URLSearchParams("mode=simulasi&tab=komparasi"),
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const render = async (p = "pilih_bulan", pd = "2026-09", ps?: string) => {
  await act(async () =>
    root.render(
      createElement(KomparasiFilter, {
        outlets: [{ id: "a", nama: "Kominot" }],
        jenis: "periode",
        a: "a",
        b: "a",
        p,
        pd,
        ps,
        pb: "pilih_bulan",
        pbd: "2026-10",
      }),
    ),
  );
};
const change = async (
  el: HTMLInputElement | HTMLSelectElement,
  value: string,
) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      el instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : HTMLSelectElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLInputElement ? "input" : "change", {
        bubbles: true,
      }),
    );
  });
};
const submit = async () => {
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
};
it("edits both months without navigation and submits once, retaining simulation mode", async () => {
  await render();
  await change(
    host.querySelector('[aria-label="B: bulan dan tahun"]')!,
    "2026-08",
  );
  expect(api.push).not.toHaveBeenCalled();
  await submit();
  expect(api.push).toHaveBeenCalledTimes(1);
  const q = new URL(api.push.mock.calls[0][0], "https://example.com")
    .searchParams;
  expect(q.get("pd")).toBe("2026-09");
  expect(q.get("pbd")).toBe("2026-08");
  expect(q.get("mode")).toBe("simulasi");
});
it("incomplete custom dates stay editable and never silently navigate to another range", async () => {
  await render("kustom", "2026-09-01");
  await submit();
  expect(api.push).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Lengkapi",
  );
  await change(
    host.querySelector('[aria-label="A: tanggal akhir"]')!,
    "2026-09-30",
  );
  await submit();
  expect(api.push).toHaveBeenCalledTimes(1);
});
