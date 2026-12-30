import { describe, expect, it } from "vitest";
import { harianBahan, ringkasGudang, ringkasOutlet, type KartuOutlet } from "../stok-masuk-keluar";

const kartu: KartuOutlet = {
  bahan: [{ bahan_id: "susu", nama: "Susu", satuan: "ml", kategori: "Susu", akhir: 700 }],
  hari: [
    { bahan_id: "susu", tanggal: "2026-12-01", masuk: 1000, pakai: 400, kembali: 50, waste: 20, marketing: 0, so: 0, koreksi: 0, keluar_lain: 0 },
    { bahan_id: "susu", tanggal: "2026-12-02", masuk: 0, pakai: 300, kembali: 0, waste: 0, marketing: 0, so: -30, koreksi: 0, keluar_lain: 0 },
  ],
};

describe("stok masuk–keluar", () => {
  it("menghitung stok awal outlet dari stok akhir dan pergerakan", () => {
    const [r] = ringkasOutlet(kartu, new Map([["susu", 20]]));
    // awal = 700 − (1000 − 650 − 20 − 0 − 30) = 400
    expect(r).toMatchObject({ awal: 400, masuk: 1000, terjual: 650, waste: 20, so: -30, akhir: 700, nilai: 14000 });
  });
  it("saldo harian berjalan berakhir pada stok akhir", () => {
    const h = harianBahan(kartu, "susu", 400);
    expect(h.map((x) => x.sisa)).toEqual([1030, 700]);
  });
  it("gudang memakai saldo awal/akhir resmi", () => {
    const [r] = ringkasGudang(
      { saldo: { kopi: [5000, 3000] }, periode: [{ p: "2026-12-01", b: "kopi", masuk: 1000, keluar: 2500, waste: 100, sesuai: -400, lain: 0 }] },
      [{ id: "kopi", nama: "Kopi", kategori: "Kopi", satuan_pakai: "gr", hargaPakai: 0.2 }],
    );
    expect(r).toMatchObject({ awal: 5000, masuk: 1000, terjual: 2500, waste: 100, so: -400, akhir: 3000, nilai: 600 });
  });
});
