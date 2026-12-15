import { expect, it } from "vitest";
import ExcelJS from "exceljs";
import { hurufKolom, isiLembarHarian, isiLembarLaporan } from "../ekspor-laporan-harian";

it("huruf kolom Excel", () => {
  expect([1, 2, 26, 27, 28, 52, 53].map(hurufKolom)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA"]);
});

it("sheet Ringkasan Laporan merujuk TOTAL sheet Catatan Harian dengan rumus + cek otomatis", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Catatan Harian");
  const kolom = [
    { key: "tunai", label: "Tunai", jenis: "jual" },
    { key: "non_tunai", label: "Non Tunai", jenis: "jual" },
    { key: "k1", label: "Es Batu", jenis: "biaya" },
    { key: "ket", label: "Keterangan", jenis: "keterangan" },
  ];
  const tot = isiLembarHarian(ws, "Uji", kolom, [
    { tanggal: "2026-11-01", nilai: [100000, 50000, 10000, "a"] },
    { tanggal: "2026-11-02", nilai: [200000, null, 5000, ""] },
  ]);
  expect(tot.tunai).toEqual({ alamat: "'Catatan Harian'!$B$5", nilai: 300000 });
  expect(ws.getCell("B5").value).toEqual({ formula: "SUM(B3:B4)", result: 300000 });
  const ws2 = wb.addWorksheet("Ringkasan Laporan");
  const r = isiLembarLaporan(ws2, {
    judul: "Ringkasan",
    total: tot,
    kanalTersembunyi: { grabfood: 7000 },
    biaya: [{ key: "k1", label: "Es Batu" }],
    isian: { persediaan_awal: 0, pembelian: 10000, tagihan_titipan: 0, persediaan_akhir: 60000, persen_sedekah: 2.5, beban: [{ nama: "Gaji", jumlah: 50000 }] },
  });
  // penjualan = 300.000 + 50.000 + grab tersembunyi 7.000; HPP = 0 + 10.000 − 60.000 = −50.000 → laba kotor > penjualan
  expect(r.totalPenjualan).toBe(357000);
  expect(r.hpp).toBe(-50000);
  expect(r.labaKotor).toBeGreaterThan(r.totalPenjualan);
  const isi: string[] = [];
  ws2.eachRow((row) => isi.push(row.values!.toString()));
  const teks = JSON.stringify(ws2.getSheetValues());
  expect(teks).toContain("'Catatan Harian'!$B$5");
  expect(teks).toContain("❌ isi persediaan awal");
  expect(teks).toContain("❌ laba kotor lebih besar dari penjualan");
  // file valid & bisa dibaca ulang
  const buf = await wb.xlsx.writeBuffer();
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(buf as ArrayBuffer);
  expect(wb2.worksheets.map((w) => w.name)).toEqual(["Catatan Harian", "Ringkasan Laporan"]);
});
