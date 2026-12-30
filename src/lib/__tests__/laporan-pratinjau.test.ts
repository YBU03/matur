import { expect, it } from "vitest";
import { periksaPratinjau, sidikIsianPratinjau } from "../laporan-pratinjau";
import type { Laporan } from "../laporan";
const laporan = () =>
  ({
    id: "draft",
    outlet_id: "a",
    periode: "2026-11-01",
    nama_outlet: "Outlet A",
    mitra: "Mitra",
    pj_laporan: "Accounting",
    penandatangan: "PJ",
    karyawan: ["A"],
    modal_awal: 0,
    persediaan_awal: 100,
    pembelian: 50.25,
    persediaan_akhir: 20,
    pendapatan: [{ nama: "Tunai", jumlah: 1000.75 }],
    diskon: 0,
    persen_sedekah: 0,
    sedekah: 0,
    beban: [],
    bagi_hasil: [
      { nama: "Mitra", persen: 10, jumlah: 87.05 },
      { nama: "Pusat", persen: 90, jumlah: 783.45 },
    ],
    transfer: [],
    laba_bersih: null,
  }) as unknown as Laporan;
it("preview diagnosis preserves exact input and does not infer payments or adjust allocations", () => {
  const l = laporan(),
    before = structuredClone(l);
  expect(periksaPratinjau(l)).toEqual([]);
  expect(l).toEqual(before);
  l.bagi_hasil[0].persen = 20;
  expect(periksaPratinjau(l).some((x) => x.teks.includes("100%"))).toBe(true);
  expect(l.bagi_hasil[0].jumlah).toBe(87.05);
});
it("invalid amounts prevent document generation; negative HPP is a warning, never silently corrected", () => {
  const l = laporan();
  l.pendapatan[0].jumlah = Infinity;
  expect(periksaPratinjau(l).some((x) => x.serius)).toBe(true);
  l.pendapatan[0].jumlah = 1000;
  l.persediaan_akhir = 999;
  expect(
    periksaPratinjau(l).some((x) => x.teks.includes("HPP bernilai negatif")),
  ).toBe(true);
  expect(l.persediaan_akhir).toBe(999);
});

it("saved status ignores JSONB key order but tracks schedule and exact input changes", () => {
  const a = {
    isian: { pend: { tunai: "100", non_tunai: "200" } },
    buka_at: "2026-12-05T02:00:00.000Z",
    alasan: "uji",
    sumber: "otomatis",
  };
  const b = {
    sumber: "otomatis",
    alasan: "uji",
    buka_at: a.buka_at,
    isian: { pend: { non_tunai: "200", tunai: "100" } },
  };
  expect(sidikIsianPratinjau(a)).toBe(sidikIsianPratinjau(b));
  expect(sidikIsianPratinjau({ ...a, buka_at: null })).not.toBe(
    sidikIsianPratinjau(a),
  );
  expect(
    sidikIsianPratinjau({
      ...a,
      isian: { pend: { tunai: "101", non_tunai: "200" } },
    }),
  ).not.toBe(sidikIsianPratinjau(a));
});
