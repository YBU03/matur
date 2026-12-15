import { expect, it } from "vitest";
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
