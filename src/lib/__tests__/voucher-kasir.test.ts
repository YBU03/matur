import { expect, it } from "vitest";
import { voucherBelumSiap } from "../voucher-kasir";
import { validasiFilter, selisihPenjualan } from "../analisis-penjualan";
const q = {
  id: "q",
  promo_id: "v",
  cakupan: "transaksi" as const,
  diskon: 5000,
  subtotal: 40000,
  nama: "Pulang Lagi",
  sampai_at: "2030-01-01",
  sisa: {},
};
it("selected physical voucher never pays normal silently, explicit uncheck restores payment", () => {
  expect(voucherBelumSiap("v", null)).toBe(true);
  expect(voucherBelumSiap("v", { ...q, promo_id: "other" })).toBe(true);
  expect(voucherBelumSiap("v", { ...q, diskon: 0 })).toBe(true);
  expect(voucherBelumSiap("v", q)).toBe(false);
  expect(voucherBelumSiap(null, null)).toBe(false);
});
it("validates actual dates, bounded periods and hour windows without fabricating zero-based growth", () => {
  const p = {
    outlet: "",
    dari: "2026-11-01",
    sampai: "2026-11-30",
    hari: [1, 2, 3, 4, 5],
    semua_jam: false,
    jam_mulai: "07:00",
    jam_selesai: "10:00",
    kanal: "",
    promo: "",
  };
  expect(() => validasiFilter(p)).not.toThrow();
  expect(() => validasiFilter({ ...p, dari: "2026-11-31" })).toThrow();
  expect(() => validasiFilter({ ...p, hari: [] })).toThrow();
  expect(() => validasiFilter({ ...p, jam_selesai: "07:00" })).toThrow();
  expect(selisihPenjualan(0, 200)).toEqual({ nominal: 200, persen: null });
});
