import { describe, expect, it } from "vitest";
import { angkaId, hitungRumusSel } from "../rumus-sel";

it("membaca angka format Indonesia", () => {
  expect(angkaId("15.000")).toBe(15000);
  expect(angkaId("1.250,5")).toBe(1250.5);
  expect(angkaId("15000")).toBe(15000);
  expect(angkaId("Rp 7.500")).toBe(7500);
  expect(angkaId("-5.000")).toBe(-5000);
  expect(angkaId("abc")).toBeNull();
  expect(angkaId("")).toBeNull();
});

it("menghitung rumus sederhana seperti Excel tanpa eval", () => {
  expect(hitungRumusSel("=15000+3500")).toBe(18500);
  expect(hitungRumusSel("=15.000 + 3.500")).toBe(18500);
  expect(hitungRumusSel("=(2*12.000)-500")).toBe(23500);
  expect(hitungRumusSel("=100/4")).toBe(25);
  expect(hitungRumusSel("=-500+1000")).toBe(500);
  expect(hitungRumusSel("=2x3")).toBe(6);
  expect(hitungRumusSel("12.000")).toBe(12000);
});

it("menolak rumus tidak valid / berbahaya", () => {
  expect(hitungRumusSel("=alert(1)")).toBeNull();
  expect(hitungRumusSel("=1/0")).toBeNull();
  expect(hitungRumusSel("=(1+2")).toBeNull();
  expect(hitungRumusSel("=1++")).toBeNull();
  expect(hitungRumusSel("=SUM(A1:A3)")).toBeNull();
});

import { hitungRumus, rujukanRumus, rumusDariTetap, rumusKeTetap, keHuruf, hurufKe } from "../rumus-sel";

describe("rumus ala Excel", () => {
  const sel: Record<string, number> = { B1: 10000, B2: 20000, B3: 5000, C1: 2 };
  const ambil = (r: { kol: number; baris: number }) => sel[`${keHuruf(r.kol)}${r.baris + 1}`] ?? null;
  const n = (s: string) => {
    const h = hitungRumus(s, ambil);
    return "nilai" in h ? h.nilai : h.galat;
  };
  it("aritmetika, persen, pangkat, format Indonesia", () => {
    expect(n("=15.000+3.500")).toBe(18500);
    expect(n("=1.250,5*2")).toBe(2501);
    expect(n("=200000*10%")).toBe(20000);
    expect(n("=2^3")).toBe(8);
    expect(n("Rp 1.250.000")).toBe(1250000);
  });
  it("rujukan sel, rentang, fungsi", () => {
    expect(n("=B1+B2")).toBe(30000);
    expect(n("=SUM(B1:B3)")).toBe(35000);
    expect(n("=jumlah(B1:B3;1000)")).toBe(36000);
    expect(n("=AVERAGE(B1:B3)")).toBe(11666.67);
    expect(n("=ROUND(B1/3;0)")).toBe(3333);
    expect(n("=IF(B1>B2;1;0)")).toBe(0);
    expect(n("=JIKA(B3<=5000, B3*C1, 0)")).toBe(10000);
    expect(n("=MAX(B1:B3)-MIN(B1:B3)")).toBe(15000);
    expect(n("=B9")).toBe(0);
  });
  it("galat jelas", () => {
    expect(n("=B1/0")).toMatch(/DIV/);
    expect(n("=FOO(1)")).toMatch(/belum didukung/);
    expect(n("=(1+2")).toMatch(/Kurung/);
    expect(hitungRumus("=B1+1")).toEqual({ galat: "Rujukan sel tidak tersedia di sini" });
  });
  it("rujukan & bentuk tetap", () => {
    expect(keHuruf(0)).toBe("A");
    expect(keHuruf(27)).toBe("AB");
    expect(hurufKe("AB")).toBe(27);
    expect(rujukanRumus("=SUM(B1:B2)+C1")).toEqual([{ kol: 1, baris: 0 }, { kol: 1, baris: 1 }, { kol: 2, baris: 0 }]);
    const kol = ["tgl", "tunai", "qris"];
    const bar = ["2026-12-01", "2026-12-02"];
    const tetap = rumusKeTetap("=SUM(B1:B2)+C2", kol, bar)!;
    expect(tetap).toBe("=SUM({tunai@2026-12-01}:{tunai@2026-12-02})+{qris@2026-12-02}");
    // urutan kolom berubah → huruf ikut berubah
    expect(rumusDariTetap(tetap, ["tgl", "qris", "tunai"], bar)).toBe("=SUM(C1:C2)+B2");
    expect(rumusDariTetap(tetap, ["tgl", "qris"], bar)).toBeNull();
    expect(rumusKeTetap("=Z9", kol, bar)).toBeNull();
  });
});
