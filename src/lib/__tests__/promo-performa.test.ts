import { describe, it, expect } from "vitest";
import {
  alokasiDiskon,
  rincianMenu,
  ringkasPerforma,
  type TransaksiPerforma,
} from "../promo-performa";
import { tabelPerforma } from "../promo-performa-ekspor";
export const transaksiContoh: TransaksiPerforma = {
  id: "a",
  nomor: 13,
  waktu: "2026-11-30T02:42:00Z",
  tanggal: "2026-11-30",
  outlet: "Kominot",
  outlet_id: "o",
  promo_id: "p",
  promo: "NGOPAG",
  kanal: "langsung",
  cakupan: "item",
  diskon: 5000,
  subtotal: 102000,
  subtotal_snapshot: 102000,
  total: 97000,
  status: "lunas",
  qty: 4,
  aturan: [
    { menu_id: "ksk", varian_ids: [], jenis: "persen", nilai: 20 },
    { menu_id: "caramel", varian_ids: [], jenis: "persen", nilai: 20 },
  ],
  rincian: { ksk: 2, caramel: 2 },
  items: [
    {
      menu_id: "ksk",
      nama: "Kopi Susu Keluarga",
      varian_ids: [],
      qty: 2,
      harga: 23000,
    },
    {
      menu_id: "caramel",
      nama: "Caramel Latte",
      varian_ids: [],
      qty: 2,
      harga: 28000,
    },
  ],
};
describe("campaign financial read model", () => {
  it("allocates a capped discount exactly once and reconciles all rupiah", () => {
    const rows = rincianMenu(transaksiContoh)!;
    expect(rows.map((r) => r.diskon)).toEqual([2255, 2745]);
    expect(rows.reduce((s, r) => s + r.diskon, 0)).toBe(5000);
    expect(rows.reduce((s, r) => s + r.bersih, 0)).toBe(97000);
  });
  it("allocates voucher once per transaction with 4 items, not 4 quota units", () => {
    const t = {
      ...transaksiContoh,
      cakupan: "transaksi" as const,
      diskon: 15000,
      total: 87000,
      rincian: { voucher: 1 },
      qty: 1,
    };
    expect(ringkasPerforma([t]).unit).toBe(1);
    expect(rincianMenu(t)!.reduce((s, i) => s + i.qty, 0)).toBe(4);
    expect(rincianMenu(t)!.reduce((s, i) => s + i.diskon, 0)).toBe(15000);
  });
  it("uses only discounted units, honors variants and partial quota in basket order", () => {
    const t = {
      ...transaksiContoh,
      subtotal: 69000,
      subtotal_snapshot: 69000,
      total: 64400,
      diskon: 4600,
      qty: 1,
      rincian: { ksk: 1 },
      items: [
        { menu_id: "ksk", nama: "KSK", varian_ids: [], qty: 3, harga: 23000 },
      ],
    };
    expect(rincianMenu(t)).toEqual([
      {
        id: "ksk",
        nama: "KSK",
        qty: 1,
        normal: 23000,
        diskon: 4600,
        bersih: 18400,
      },
    ]);
    expect(
      rincianMenu({ ...t, aturan: [{ ...t.aturan[0], varian_ids: ["v"] }] }),
    ).toBeNull();
  });
  it("excludes void/deleted and does not invent missing or corrected historical prices", () => {
    const r = ringkasPerforma([
      transaksiContoh,
      { ...transaksiContoh, id: "b", status: "void" },
      { ...transaksiContoh, id: "c", status: "dihapus" },
    ]);
    expect(r.aktif.length).toBe(1);
    expect(r.diskon).toBe(5000);
    expect(rincianMenu({ ...transaksiContoh, subtotal: 110000 })).toBeNull();
    expect(
      rincianMenu({
        ...transaksiContoh,
        items: [{ ...transaksiContoh.items[0], harga: null }],
      }),
    ).toBeNull();
  });
  it("export numbers use identical filtered report totals", () => {
    const tables = tabelPerforma({ transaksi: [transaksiContoh], kuota: [] });
    expect(tables[0].rows).toContainEqual(["Diskon promo", 5000]);
    expect(tables[2].rows.reduce((s, r) => s + Number(r[3]), 0)).toBe(5000);
    expect(alokasiDiskon(1, [1, 1, 1])).toEqual([1, 0, 0]);
  });
});
