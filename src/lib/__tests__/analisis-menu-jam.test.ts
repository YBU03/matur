import { describe, expect, it } from "vitest";
import { rekapHarian, ringkasJam, type HasilMenuJam } from "../analisis-menu-jam";

const h: HasilMenuJam = {
  dari: "2026-12-01", sampai: "2026-12-03", hpp: false, outlets: [],
  menu: [{ menu_id: "k", nama: "KSK", kategori: "Coffee", induk: "KSK", qty: 5, omzet: 100, hpp: null, transaksi: 4, varian: null, per_outlet: null }],
  harian: [
    { tanggal: "2026-12-01", menu_id: "k", outlet_id: "a", qty: 2, omzet: 40 },
    { tanggal: "2026-12-01", menu_id: "k", outlet_id: "b", qty: 1, omzet: 20 },
    { tanggal: "2026-12-03", menu_id: "k", outlet_id: "a", qty: 2, omzet: 40 },
  ],
  jam: [{ jam: 9, transaksi: 6, omzet: 1, hari: 3 }, { jam: 15, transaksi: 9, omzet: 1, hari: 3 }],
  hari_jam: [{ hari: 1, jam: 15, transaksi: 4, omzet: 1 }],
  tanggal_jam: [], jumlah_hari: 3, jumlah_hari_minggu: { "1": 2 },
};

describe("analisis menu & jam", () => {
  it("rekap per hari mengisi tanggal kosong dengan 0 dan bisa difilter outlet", () => {
    const r = rekapHarian(h, ["k"]);
    expect(r.baris.map((b) => b.total)).toEqual([3, 0, 2]);
    expect(r.totalQty).toBe(5);
    expect(rekapHarian(h, ["k"], ["a"]).totalQty).toBe(4);
  });
  it("jam ramai: rata-rata per hari dan puncak", () => {
    const j = ringkasJam(h);
    expect(j.puncak[0].jam).toBe(15);
    expect(j.jam[1].rata).toBe(3);
    expect(j.hariJam[0].rata).toBe(2);
  });
});
