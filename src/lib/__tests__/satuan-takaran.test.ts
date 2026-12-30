import { describe, expect, it } from "vitest";
import { bacaAngka, cekTakaran, dariDasar, faktorSatuan, keDasar, opsiSatuan } from "../satuan-takaran";

const lemon = { satuan_pakai: "gr", satuan_beli: "pack", konversi: 640 };
const lychee = { satuan_pakai: "buah", satuan_beli: "kaleng", konversi: 18 };
const susu = { satuan_pakai: "ml", satuan_beli: "pack", konversi: 946 };

describe("satuan takaran fleksibel", () => {
  it("menyediakan satuan sekeluarga + satuan beli", () => {
    const s = opsiSatuan(lemon).map((o) => o.satuan);
    expect(s).toEqual(["gr", "mg", "ons", "kg", "pack"]);
    expect(opsiSatuan(susu).map((o) => o.satuan)).toContain("liter");
    expect(opsiSatuan(lychee).map((o) => o.satuan)).toEqual(["buah", "pcs", "lusin", "kaleng"]);
  });
  it("mengonversi ke satuan pakai dan kembali", () => {
    expect(keDasar(0.007, faktorSatuan(lemon, "pack"))).toBe(4.48);
    expect(keDasar(0.15, faktorSatuan(susu, "liter"))).toBe(150);
    expect(keDasar(1, faktorSatuan(susu, "sdm"))).toBe(15);
    expect(dariDasar(4.48, faktorSatuan(lemon, "pack"))).toBe("0,007");
    expect(dariDasar(150, faktorSatuan(susu, "liter"))).toBe("0,15");
    expect(faktorSatuan(lemon, "tidak-ada")).toBe(1);
  });
  it("membaca koma/titik desimal", () => {
    expect(bacaAngka("18,5")).toBe(18.5);
    expect(bacaAngka("0.114")).toBe(0.114);
    expect(bacaAngka("")).toBeNaN();
  });
  it("memberi peringatan takaran janggal", () => {
    expect(cekTakaran(0.01, lemon)).toMatch(/salah satuan/);
    expect(cekTakaran(0.114, lemon)).toMatch(/sejumput/);
    expect(cekTakaran(4.48, lemon)).toBeNull();
    expect(cekTakaran(0.05, lychee)).toMatch(/Pecahan/);
    expect(cekTakaran(1, lychee)).toBeNull();
  });
});
