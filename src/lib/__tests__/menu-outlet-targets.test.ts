import { describe, expect, it } from "vitest";
import { menuOutletTargets } from "../menu-outlet-targets";

describe("pilihan outlet saat menambah menu", () => {
  const available = ["kominot", "uhb", "baru"];

  it("memakai hanya outlet yang dicentang", () => {
    expect(menuOutletTargets(available, ["kominot", "baru"], false)).toEqual({ ids: ["kominot", "baru"] });
  });

  it("semua outlet mengikuti daftar aktif dari server, bukan pilihan lama di browser", () => {
    expect(menuOutletTargets(available, ["kominot"], true)).toEqual({ ids: available });
  });

  it("menolak pilihan kosong, duplikat, dan outlet yang tidak tersedia", () => {
    expect(menuOutletTargets(available, [], false).error).toBeTruthy();
    expect(menuOutletTargets(available, ["uhb", "uhb"], false).error).toBeTruthy();
    expect(menuOutletTargets(available, ["outlet-lain"], false).error).toBeTruthy();
  });
});
