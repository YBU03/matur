import { describe, expect, it } from "vitest";
import { daftarTanggal, susunHarian } from "../titipan-harian";

describe("titipan per tanggal", () => {
  it("daftar tanggal dibatasi hari ini", () => {
    expect(daftarTanggal("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(daftarTanggal("2026-12-01", "2026-12-31", "2026-12-03")).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });
  it("sisa kumulatif per tanggal = awal + masuk − terjual − retur − rusak ± koreksi", () => {
    const tgl = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const m = susunHarian(
      {
        awal: { a: 5 },
        hari: [
          { barang_id: "a", tanggal: "2026-12-01", masuk: 10, retur: 0, rusak: 1, koreksi: 0, terjual: 4, catatan: 2 },
          { barang_id: "a", tanggal: "2026-12-03", masuk: 0, retur: 2, rusak: 0, koreksi: -1, terjual: 3, catatan: 2 },
        ],
      },
      ["a", "b"],
      tgl,
    );
    expect(m.get("a")!.map((s) => s.sisa)).toEqual([10, 10, 4]);
    expect(m.get("a")![2].awal).toBe(10);
    expect(m.get("b")!.map((s) => s.sisa)).toEqual([0, 0, 0]);
  });
});
