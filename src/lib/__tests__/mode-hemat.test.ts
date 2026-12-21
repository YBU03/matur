import { describe, expect, it } from "vitest";
import { aturTidur, batasDiam, jamTenang, saatBangun, statusTidur, tandaiSibuk, SETELAN_HEMAT_AWAL } from "../mode-hemat";

const wib = (jam: number) => new Date(Date.UTC(2026, 11, 21, (jam - 7 + 24) % 24, 0));

describe("mode hemat", () => {
  it("jam tenang 02–06 WIB, termasuk rentang lewat tengah malam", () => {
    expect(jamTenang(SETELAN_HEMAT_AWAL, wib(3))).toBe(true);
    expect(jamTenang(SETELAN_HEMAT_AWAL, wib(6))).toBe(false);
    expect(jamTenang({ ...SETELAN_HEMAT_AWAL, tenang_mulai: 22, tenang_selesai: 5 }, wib(23))).toBe(true);
    expect(batasDiam(SETELAN_HEMAT_AWAL, wib(3))).toBe(60_000);
    expect(batasDiam(SETELAN_HEMAT_AWAL, wib(12))).toBe(600_000);
  });
  it("tidak tidur selama keranjang berisi, dan memberi tahu saat bangun", () => {
    let bangun = 0;
    const henti = saatBangun(() => bangun++);
    tandaiSibuk("pos", true);
    aturTidur(true);
    expect(statusTidur()).toBe(false);
    tandaiSibuk("pos", false);
    aturTidur(true);
    expect(statusTidur()).toBe(true);
    aturTidur(false);
    expect(bangun).toBe(1);
    henti();
  });
});
