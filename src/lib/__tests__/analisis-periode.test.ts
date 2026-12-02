import { describe, it, expect } from "vitest";
import {
  benturanPeriode,
  durasiCampaign,
  mingguPembanding,
  samakanHariLengkap,
  periodeEfektif,
} from "../analisis-periode";
import type { FilterPenjualan } from "../analisis-penjualan";
describe("periode campaign", () => {
  it("menerima contoh lintas November–Desember dan menolak hari bertabrakan", () => {
    expect(
      benturanPeriode(
        { dari: "2026-11-23", sampai: "2026-11-28" },
        { dari: "2026-11-30", sampai: "2026-12-05" },
      ),
    ).toBe("");
    expect(
      benturanPeriode(
        { dari: "2026-11-23", sampai: "2026-11-30" },
        { dari: "2026-11-30", sampai: "2026-12-05" },
      ),
    ).toContain("2026-11-29");
  });
  it("membandingkan 14 hari dengan 14 hari sebelumnya, termasuk lintas tahun", () => {
    expect(durasiCampaign("2026-12-28", "2027-01-10")).toEqual({
      a: { dari: "2026-12-14", sampai: "2026-12-27" },
      b: { dari: "2026-12-28", sampai: "2027-01-10" },
    });
  });
  it("pintasan mingguan Senin–Minggu melewati tahun", () => {
    expect(mingguPembanding("2027-01-01")).toEqual({
      a: { dari: "2026-12-21", sampai: "2026-12-27" },
      b: { dari: "2026-12-28", sampai: "2027-01-03" },
    });
  });
  it("menyamakan hari lengkap dan mengecualikan hari berjalan", () => {
    expect(
      samakanHariLengkap(
        { dari: "2026-11-23", sampai: "2026-11-28" },
        { dari: "2026-11-30", sampai: "2026-12-05" },
        "2026-12-02",
      ),
    ).toEqual({
      a: { dari: "2026-11-23", sampai: "2026-11-24" },
      b: { dari: "2026-11-30", sampai: "2026-12-01" },
    });
  });
  it("tidak mengubah tanggal diminta ketika membatasi grafik sampai hari ini", () => {
    const p = { dari: "2026-11-30", sampai: "2026-12-05" } as FilterPenjualan;
    expect(periodeEfektif(p, "2026-12-02").sampai).toBe("2026-12-02");
    expect(p.sampai).toBe("2026-12-05");
  });
});
it("menyamakan jumlah hari terpilih ketika rentang awal berbeda panjang", () => {
  const r = samakanHariLengkap(
    { dari: "2026-11-23", sampai: "2026-11-23" },
    { dari: "2026-11-30", sampai: "2026-12-05" },
    "2026-12-02",
    [1, 2, 3, 4, 5],
  );
  expect(r.b.sampai).toBe("2026-11-30");
});

it("tidak merusak render ketika input tanggal sedang dikosongkan", () => {
  expect(
    benturanPeriode(
      { dari: "2026-11-23", sampai: "2026-11-28" },
      { dari: "", sampai: "2026-12-05" },
    ),
  ).toBe("");
});
