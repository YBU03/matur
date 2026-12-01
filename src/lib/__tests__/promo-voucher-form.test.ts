// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { PromoPanel } from "@/app/(app)/promo/panel";
import { semuaMenuVoucher, validasiFormPromo } from "../promo-form";
import type { Promo } from "../promo";
const api = vi.hoisted(() => ({
  simpanPromo: vi.fn(),
  tanya: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/lib/promo-actions", () => ({
  simpanPromo: api.simpanPromo,
  arsipPromo: vi.fn(),
}));
vi.mock("@/components/dialog-tanya", () => ({ tanya: api.tanya }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: api.refresh }),
}));
const promo: Promo = {
  id: "voucher",
  nama: "Voucher Pulang Lagi",
  aktif: true,
  cakupan: "transaksi",
  nilai_voucher: 5000,
  minimum_belanja: 35000,
  dasar_minimum: "keranjang",
  boleh_manual: false,
  mulai: "2026-11-30",
  selesai: "2026-12-07",
  jam_mulai: "00:00",
  jam_selesai: "23:59:59",
  semua_outlet: false,
  outlet_ids: ["o"],
  aturan: [],
  kuota: null,
  per_menu: false,
  bersama: false,
  versi: 1,
};
let host: HTMLDivElement, root: Root;
const button = (s: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === s,
  )!;
beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  api.tanya.mockResolvedValue(true);
  api.simpanPromo.mockResolvedValue({ id: "voucher" });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render(p: Promo = promo) {
  await act(async () =>
    root.render(
      createElement(PromoPanel, {
        promos: [p],
        outlets: [{ id: "o", nama: "Outlet Uji" }],
        menus: [
          { id: "kopi", nama: "Kopi" },
          { id: "snack", nama: "Snack" },
        ],
        variants: [],
        laporan: [],
        performa: { transaksi: [], kuota: [] },
        bisaEdit: true,
        spv: false,
        dari: "2026-11-30",
        sampai: "2026-12-07",
        outlet: "o",
      }),
    ),
  );
  const edit = [...host.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Edit"),
  )!;
  await act(async () => edit.click());
}
it("blocks empty menu before save or activation confirmation and places error inside sticky footer", async () => {
  await render();
  await act(async () => button("Simpan promo").click());
  expect(api.simpanPromo).not.toHaveBeenCalled();
  expect(api.tanya).not.toHaveBeenCalled();
  const err = document.querySelector('[role="alert"]')!;
  expect(err.textContent).toContain("Belum ada menu");
  expect(err.closest(".sticky")).toBeTruthy();
});
it("selects every current menu and unrestricted variants, then saves exact voucher terms once", async () => {
  await render();
  await act(async () => button("Gunakan semua menu & varian").click());
  await act(async () => button("Simpan promo").click());
  expect(api.simpanPromo).toHaveBeenCalledOnce();
  expect(api.simpanPromo.mock.calls[0][0]).toMatchObject({
    cakupan: "transaksi",
    nilai_voucher: 5000,
    minimum_belanja: 35000,
    dasar_minimum: "keranjang",
    mulai: "2026-11-30",
    selesai: "2026-12-07",
    outlet_ids: ["o"],
    boleh_manual: false,
    aturan: [
      { menu_id: "kopi", varian_ids: [] },
      { menu_id: "snack", varian_ids: [] },
    ],
  });
  expect(api.refresh).toHaveBeenCalledOnce();
});
it("keeps form open and surfaces server errors beside save", async () => {
  api.simpanPromo.mockResolvedValue({
    error: "Promo diubah pengguna lain. Muat ulang",
  });
  await render({
    ...promo,
    aturan: semuaMenuVoucher([{ id: "kopi", nama: "Kopi" }]),
  });
  await act(async () => button("Simpan promo").click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "diubah",
  );
  expect(button("Simpan promo")).toBeTruthy();
  expect(api.refresh).not.toHaveBeenCalled();
});
it("rejects invalid amount/minimum, duplicate IDs, missing outlet and reversed dates", () => {
  const p = {
    ...promo,
    aturan: semuaMenuVoucher([{ id: "kopi", nama: "Kopi" }]),
  };
  expect(validasiFormPromo(p)).toBe("");
  for (const change of [
    { nilai_voucher: 0 },
    { minimum_belanja: -1 },
    { outlet_ids: [] },
    { selesai: "2026-11-01" },
    { aturan: [...p.aturan, ...p.aturan] },
  ])
    expect(validasiFormPromo({ ...p, ...change })).not.toBe("");
  expect(
    semuaMenuVoucher([
      { id: "a", nama: "A" },
      { id: "a", nama: "A" },
    ]),
  ).toHaveLength(1);
});
