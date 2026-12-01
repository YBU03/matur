import { expect, it } from "vitest";
import {
  periodeKomparasi,
  potonganBulan,
  komparasiSebelumnya,
} from "../komparasi-periode";
import { rencanaSumber, angkaResmi } from "../komparasi-sumber";
import type { Laporan } from "../laporan";
const today = "2026-12-01";
it("bebas memilih September vs Oktober, termasuk tahun berbeda dan tahun kabisat", () => {
  expect(
    periodeKomparasi("pilih_bulan", "2026-09", undefined, today),
  ).toMatchObject({ dari: "2026-09-01", sampai: "2026-09-30", hari: 30 });
  expect(
    periodeKomparasi("pilih_bulan", "2026-10", undefined, today).hari,
  ).toBe(31);
  expect(
    periodeKomparasi("pilih_bulan", "2024-02", undefined, today).sampai,
  ).toBe("2024-02-29");
  expect(
    periodeKomparasi("bulan_lalu", undefined, undefined, "2026-01-10").dari,
  ).toBe("2025-12-01");
});
it("bulan berjalan berhenti hari ini; tanggal tidak lengkap/terbalik/palsu/future ditolak", () => {
  expect(
    periodeKomparasi("pilih_bulan", "2026-12", undefined, today).hari,
  ).toBe(1);
  for (const [p, a, b] of [
    ["kustom", "2026-09-01", undefined],
    ["kustom", "2026-10-01", "2026-09-01"],
    ["kustom", "2026-02-30", "2026-03-01"],
    ["pilih_bulan", "2027-01", undefined],
    ["pilih_bulan", "2026-13", undefined],
    ["kustom", "2026-12-01", "2026-12-02"],
  ])
    expect(() => periodeKomparasi(p!, a, b, today)).toThrow();
});
it("memisahkan pergantian bulan secara tepat tanpa duplikasi atau hari hilang", () => {
  expect(potonganBulan({ dari: "2026-09-30", sampai: "2026-11-02" })).toEqual([
    { dari: "2026-09-30", sampai: "2026-09-30", penuh: false },
    { dari: "2026-10-01", sampai: "2026-10-31", penuh: true },
    { dari: "2026-11-01", sampai: "2026-11-02", penuh: false },
  ]);
});
const report = {
  id: "oct",
  periode: "2026-10-01",
  pendapatan: [{ nama: "Penjualan", jumlah: 88535871 }],
  diskon: 0,
  persediaan_awal: 0,
  pembelian: 40000000,
  persediaan_akhir: 0,
  bagi_hasil: [],
  transfer: [],
  beban: [],
  sedekah: 0,
  laba_bersih: 28073805.81,
} as unknown as Laporan;
it("memakai laporan resmi sekali, mempertahankan desimal, dan tidak memalsukan data harian", () => {
  const r = periodeKomparasi("pilih_bulan", "2026-10", undefined, today);
  expect(rencanaSumber(r, [report])[0].laporan?.id).toBe("oct");
  expect(angkaResmi(report)).toMatchObject({
    omzet: 88535871,
    laba: 28073805.81,
  });
  expect(() =>
    rencanaSumber(
      periodeKomparasi("kustom", "2026-10-02", "2026-10-05", today),
      [report],
    ),
  ).toThrow("bulan penuh");
  expect(() => rencanaSumber(r, [report, report])).toThrow("lebih dari satu");
  expect(rencanaSumber(r, [])[0].laporan).toBeNull();
});

it("bulan sebelumnya mengikuti kalender dan tidak memotong laporan Agustus", () => {
  const a = periodeKomparasi("pilih_bulan", "2026-09", undefined, today);
  expect(komparasiSebelumnya("pilih_bulan", a, today)).toMatchObject({
    dari: "2026-08-01",
    sampai: "2026-08-31",
    hari: 31,
  });
});
