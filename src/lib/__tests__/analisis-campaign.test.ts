import { it, expect } from "vitest";
import { rincianCampaign } from "../analisis-campaign";
import type { AnalisisPenjualan, FilterPenjualan } from "../analisis-penjualan";
it("memisahkan ID campaign bernama sama, memasukkan nol, tanpa menghitung ganda", () => {
  const d = {
    promo_pilihan: [
      { id: "a", nama: "Promo" },
      { id: "b", nama: "Promo" },
    ],
    campaign: [
      {
        id: "a",
        nama: "Promo",
        trx: 2,
        kotor: 100,
        bersih: 90,
        diskon: 10,
        qty: 3,
      },
    ],
  } as AnalisisPenjualan;
  const r = rincianCampaign(d, {
    outlet: "",
    campaign_ids: ["a", "a", "b"],
  } as FilterPenjualan);
  expect(r).toHaveLength(2);
  expect(r.map((x) => x.trx)).toEqual([2, 0]);
});
