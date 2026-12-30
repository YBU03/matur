import { describe, expect, it } from "vitest";
import { susunRinci, KELUAR_RINCI } from "../catatan-rinci";

describe("Catatan Harian rinci (format akunting)", () => {
  const kat = [{ id: "es", nama: "Es Kristal" }, { id: "snack", nama: "Pembelian Snack dan Dessert" }];
  const blok = susunRinci(
    [{ tanggal: "2026-11-18", tunai: 813000, non_tunai: 28000, tumbler: 2000, shift: 1 }],
    [],
    [
      { id: "1", tanggal: "2026-11-18", kategori_id: "es", jumlah: 48000, keterangan: "Es batu", sumber: "laci" },
      { id: "2", tanggal: "2026-11-18", kategori_id: "snack", jumlah: 14000, keterangan: "Burnt Cheesecake", sumber: "laci" },
      { id: "3", tanggal: "2026-11-18", kategori_id: "snack", jumlah: 17000, keterangan: "Ice Berg Cheesecake", sumber: "laci" },
    ],
    kat,
    [{ id: "p", tanggal: "2026-11-18", jenis: "influencer", penerima: "rzyynac", items: [{ nama: "KSK", qty: 2 }], total_hpp: 9000 }],
  );
  it("satu blok per tanggal: penjualan (tumbler masuk Non Tunai), item per baris, grup, marketing per nama, subtotal", () => {
    expect(blok).toHaveLength(1);
    const b = blok[0];
    expect(b.shift).toBe("Full Shift");
    expect(b.jual.slice(0, 2)).toEqual([813000, 30000]);
    expect(b.baris.map((x) => x.jenis)).toEqual(["item", "grup", "item", "item", "marketing", "subtotal"]);
    expect(b.baris.find((x) => x.jenis === "grup")).toMatchObject({ teks: "Pembelian Snack dan Dessert" });
    expect(b.baris.find((x) => x.jenis === "marketing")).toMatchObject({ teks: "influencer rzyynac" });
    expect(b.baris.at(-1)).toEqual({ jenis: "subtotal", nilai: 79000 });
    expect(b.keluar[KELUAR_RINCI.indexOf("Es Kristal")]).toBe(48000);
    expect(b.keluar[KELUAR_RINCI.indexOf("Bahan Baku")]).toBe(31000);
  });
});
