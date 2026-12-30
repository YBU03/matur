import { describe, expect, it } from "vitest";
import { susunKartu } from "../kartu-stok-harian";

describe("kartu stok harian", () => {
  it("rekonstruksi mundur dari saldo akhir", () => {
    const m = susunKartu(
      {
        bahan: [{ bahan_id: "a", nama: "Fresh Milk", satuan: "ml", kategori: null, akhir: 700, minimum: 0, aktif: true }],
        hari: [
          { bahan_id: "a", tanggal: "2026-12-01", masuk: 1000, pakai: 300, kembali: 100, waste: 0, marketing: 0, so: 0, koreksi: 0, keluar_lain: 0 },
          { bahan_id: "a", tanggal: "2026-12-03", masuk: 0, pakai: 200, kembali: 0, waste: 50, marketing: 0, so: -50, koreksi: 0, keluar_lain: 0 },
        ],
      },
      ["2026-12-01", "2026-12-02", "2026-12-03"],
    );
    const xs = m.get("a")!;
    expect(xs.map((s) => s.sisa)).toEqual([1000, 1000, 700]);
    expect(xs[0].awal).toBe(200);
    expect(xs[0].terjual).toBe(200);
    expect(xs[1].ada).toBe(false);
  });
});

import { rekapPeriode } from "../kartu-stok-harian";
describe("rekap awal-akhir periode", () => {
  it("awal + masuk − terjual − buang + SO + koreksi = sisa", () => {
    const data = {
      bahan: [{ bahan_id: "b", nama: "Susu", satuan: "ml", kategori: null, akhir: 700, minimum: 0, aktif: true }],
      hari: [
        { bahan_id: "b", tanggal: "2026-12-30", masuk: 1000, pakai: 400, kembali: 50, waste: 20, marketing: 0, so: -30, koreksi: 0, keluar_lain: 0 },
        { bahan_id: "b", tanggal: "2026-12-31", masuk: 0, pakai: 100, kembali: 0, waste: 0, marketing: 0, so: 0, koreksi: 0, keluar_lain: 0 },
      ],
    };
    const r = rekapPeriode(susunKartu(data, ["2026-12-30", "2026-12-31"]).get("b")!, 700);
    expect(r).toMatchObject({ masuk: 1000, terjual: 450, buang: 20, so: -30, sisa: 700 });
    expect(r.awal + r.masuk - r.terjual - r.buang + r.so + r.koreksi).toBeCloseTo(r.sisa);
  });
});
