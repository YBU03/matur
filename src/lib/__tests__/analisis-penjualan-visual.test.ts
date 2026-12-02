import { expect, it } from "vitest";
import {
  komposisiPenjualan,
  seriHarianPenjualan,
  tanggalVisual,
} from "../analisis-penjualan-visual";
import type { AnalisisPenjualan, FilterPenjualan } from "../analisis-penjualan";
const filter: FilterPenjualan = {
  outlet: "",
  dari: "2026-11-27",
  sampai: "2026-12-01",
  hari: [1, 2, 3, 4, 5],
  semua_jam: true,
  jam_mulai: "07:00",
  jam_selesai: "10:00",
  kanal: "",
  promo: "",
};
it("series fills only selected operating days and uses source net and discount independently", () => {
  const rows = seriHarianPenjualan(
    {
      harian: [
        { tanggal: "2026-11-27", trx: 2, bersih: 70000, diskon: 10000 },
        { tanggal: "2026-11-28", trx: 99, bersih: 999999, diskon: 90000 },
        { tanggal: "2026-12-01", trx: 1, bersih: 40000, diskon: 0 },
      ],
    },
    filter,
  );
  expect(rows).toEqual([
    { tanggal: "2026-11-27", trx: 2, bersih: 70000, diskon: 10000 },
    { tanggal: "2026-11-30", trx: 0, bersih: 0, diskon: 0 },
    { tanggal: "2026-12-01", trx: 1, bersih: 40000, diskon: 0 },
  ]);
  expect(rows.reduce((s, r) => s + r.bersih, 0)).toBe(110000);
  expect(tanggalVisual("2026-12-01")).toContain("1");
});
it("composition uses complete summary rather than current transaction page; no fake portions on empty data", () => {
  const data = {
    ringkasan: {
      bersih: 35000000,
      promo_bersih: 14000000,
      trx: 1000,
      promo_trx: 400,
    },
    baris: [],
  } as unknown as AnalisisPenjualan;
  expect(komposisiPenjualan(data).map((r) => [r.nilai, r.transaksi])).toEqual([
    [14000000, 400],
    [21000000, 600],
  ]);
  expect(
    komposisiPenjualan({
      ...data,
      ringkasan: {
        ...data.ringkasan,
        bersih: 0,
        promo_bersih: 0,
        trx: 0,
        promo_trx: 0,
      },
    }).every((r) => r.nilai === 0 && r.transaksi === 0),
  ).toBe(true);
});
