// Ekspor Catatan Harian ke Excel dengan susunan persis file inputan harian Ruma (format akunting):
// Sheet "Transaksi": A Tanggal · B–C Keterangan · Penjualan (8 kanal) · Pengeluaran (16 kategori) · Total · Kas.
// Tiap tanggal: baris Full Shift + penjualan, lalu satu baris per pengeluaran (grup bila >1 item), produk
// marketing/influencer per penerima, dan subtotal "Rp …". Sheet "Laporan Keuangan": rumus ke TOTAL sheet Transaksi.
// Angka penjualan memakai nilai akhir (POS / dashboard platform + koreksi) — tidak ada angka yang diubah.
import type { Manual } from "@/lib/harian";
import { JUAL_RINCI, KELUAR_RINCI, susunRinci } from "@/lib/catatan-rinci";
import { isiLembarLaporan, type IsianLaporanHarian } from "@/lib/ekspor-laporan-harian";
import type { Biaya, Hari, ProdukKeluar } from "./catatan-view";

type Kat = { id: string; nama: string; grup: string; urutan: number };

const KOL_JUAL = 4; // D
const KOL_KELUAR = KOL_JUAL + JUAL_RINCI.length; // L
const KOL_AB = KOL_KELUAR + KELUAR_RINCI.length; // Total Penjualan
const KOL_AC = KOL_AB + 1; // Total Pengeluaran
const KOL_KAS = KOL_AB + 2;
const LEBAR = KOL_AB + 4;
const HIJAU = "FFC5E0B3";
const RP = '_("Rp"* #,##0_);_("Rp"* (#,##0);_("Rp"* "-"_);_(@_)';
const huruf = (c: number) => {
  let s = "";
  for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export async function eksporExcel(
  outlet: string,
  bulan: string,
  hari: Hari[],
  manual: Manual[],
  biaya: Biaya[],
  kategori: Kat[],
  produk: ProdukKeluar[],
  isian: IsianLaporanHarian | null = null,
) {
  const { Workbook } = (await import("exceljs")).default;
  const wb = new Workbook();
  const ws = wb.addWorksheet("Transaksi");
  const judul = new Date(`${bulan}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  const garis = { style: "thin" } as const;
  const kotak = { top: garis, left: garis, bottom: garis, right: garis };

  ws.getCell("D1").value = `LAPORAN OUTLET ${outlet.toUpperCase()}`;
  ws.getCell("D1").font = { bold: true, size: 14 };
  ws.getCell("D2").value = `Per ${judul}`;
  ws.getCell("D2").font = { bold: true };

  // header 3 baris (4–6), hijau seperti file akunting
  const sel = (r: number, c: number, v: string) => {
    const x = ws.getCell(r, c);
    x.value = v;
    x.font = { bold: true };
    x.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HIJAU } };
    x.border = kotak;
  };
  for (let r = 4; r <= 6; r++) for (let c = 1; c <= LEBAR; c++) sel(r, c, "");
  sel(4, 1, "Tanggal");
  ws.mergeCells(4, 1, 6, 1);
  sel(4, 2, "Keterangan");
  ws.mergeCells(4, 2, 6, 3);
  sel(4, KOL_JUAL, "Penjualan");
  ws.mergeCells(4, KOL_JUAL, 5, KOL_KELUAR - 1);
  JUAL_RINCI.forEach(([, l], i) => sel(6, KOL_JUAL + i, l));
  sel(4, KOL_KELUAR, "Pengeluaran");
  ws.mergeCells(4, KOL_KELUAR, 5, KOL_AB - 1);
  KELUAR_RINCI.forEach((l, i) => sel(6, KOL_KELUAR + i, l));
  sel(4, KOL_AB, "Total");
  ws.mergeCells(4, KOL_AB, 5, KOL_AC);
  sel(6, KOL_AB, "Penjualan");
  sel(6, KOL_AC, "Pengeluaran");
  ["Kas Seharusnya", "Setoran Aktual", "Selisih Kas"].forEach((label, i) => {
    sel(4, KOL_KAS + i, label);
    ws.mergeCells(4, KOL_KAS + i, 6, KOL_KAS + i);
  });

  const blok = susunRinci(hari, manual, biaya, kategori, produk);
  const awal = 7;
  let r = awal;
  for (const b of blok) {
    const barisTgl = r;
    ws.getCell(r, 1).value = new Date(`${b.tanggal}T00:00:00Z`);
    ws.getCell(r, 2).value = b.shift;
    b.jual.forEach((n, i) => (ws.getCell(r, KOL_JUAL + i).value = n || null));
    b.kas.forEach((n, i) => (ws.getCell(r, KOL_KAS + i).value = n));
    ws.getRow(r).font = { bold: true };
    r++;
    for (const x of b.baris) {
      if (x.jenis === "grup") {
        ws.getCell(r, 2).value = x.teks;
        ws.getCell(r, 2).font = { bold: true, italic: true };
      } else if (x.jenis === "item") {
        ws.getCell(r, 3).value = x.teks;
        ws.getCell(r, KOL_KELUAR + x.kolom).value = x.nilai;
      } else if (x.jenis === "marketing") {
        ws.getCell(r, 3).value = x.teks;
        ws.getCell(r, 3).font = { color: { argb: "FF7C3AED" } };
        ws.getCell(r, KOL_KAS + 3).value = x.ket;
        ws.getCell(r, KOL_KAS + 3).font = { italic: true, color: { argb: "FF7C3AED" } };
      } else {
        ws.getCell(r, 2).value = "Rp";
        ws.getCell(r, 3).value = x.nilai;
        ws.getCell(r, 3).numFmt = "#,##0";
        ws.getCell(r, 3).alignment = { horizontal: "right" };
        ws.getRow(r).font = { bold: true };
      }
      r++;
    }
    const akhir = r - 1;
    ws.getCell(barisTgl, KOL_AB).value = { formula: `SUM(${huruf(KOL_JUAL)}${barisTgl}:${huruf(KOL_KELUAR - 2)}${barisTgl})-${huruf(KOL_KELUAR - 1)}${barisTgl}`, result: b.totalJual };
    ws.getCell(barisTgl, KOL_AC).value = { formula: `SUM(${huruf(KOL_KELUAR)}${barisTgl}:${huruf(KOL_AB - 1)}${akhir})`, result: b.totalKeluar };
    // garis tipis di seluruh blok supaya rapi seperti file akunting
    for (let i = barisTgl; i <= akhir; i++) for (let c = 1; c <= LEBAR; c++) ws.getCell(i, c).border = { left: garis, right: garis, ...(i === akhir ? { bottom: garis } : {}) };
  }

  // baris total
  const tot = r + 1;
  ws.getCell(tot, 1).value = "TOTAL";
  const total: Record<string, { alamat: string; nilai: number }> = {};
  for (let c = KOL_JUAL; c <= LEBAR; c++) {
    const nilai =
      c < KOL_KELUAR ? blok.reduce((n, b) => n + b.jual[c - KOL_JUAL], 0)
      : c < KOL_AB ? blok.reduce((n, b) => n + b.keluar[c - KOL_KELUAR], 0)
      : c === KOL_AB ? blok.reduce((n, b) => n + b.totalJual, 0)
      : c === KOL_AC ? blok.reduce((n, b) => n + b.totalKeluar, 0)
      : blok.reduce((n, b) => n + Number(b.kas[c - KOL_KAS] ?? 0), 0);
    ws.getCell(tot, c).value = { formula: `SUM(${huruf(c)}${awal}:${huruf(c)}${Math.max(awal, r)})`, result: nilai };
    const alamat = `'Transaksi'!$${huruf(c)}$${tot}`;
    if (c < KOL_KELUAR) total[JUAL_RINCI[c - KOL_JUAL][0]] = { alamat, nilai };
    else if (c < KOL_AB) total[`keluar_${c - KOL_KELUAR}`] = { alamat, nilai };
  }
  for (let c = 1; c <= LEBAR; c++) {
    const x = ws.getCell(tot, c);
    x.font = { bold: true };
    x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HIJAU } };
    x.border = kotak;
  }
  ws.getCell(tot + 2, 2).value = "Penjualan − Pengeluaran (bukan laba bersih / HPP)";
  ws.getCell(tot + 2, KOL_AB).value = { formula: `${huruf(KOL_AB)}${tot}-${huruf(KOL_AC)}${tot}` };
  ws.getRow(tot + 2).font = { bold: true };

  ws.getColumn(1).numFmt = "dd mmmm yyyy";
  ws.getColumn(1).width = 19;
  ws.getColumn(2).width = 16;
  ws.getColumn(3).width = 40;
  for (let c = KOL_JUAL; c <= LEBAR; c++) {
    ws.getColumn(c).width = 15;
    for (let i = awal; i <= tot + 2; i++) ws.getCell(i, c).numFmt = RP;
  }
  ws.getColumn(KOL_KAS + 3).width = 50;
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: 6 }];

  // Sheet 2: Laporan Keuangan (rumus ke TOTAL sheet Transaksi)
  isiLembarLaporan(wb.addWorksheet("Laporan Keuangan"), {
    judul: `Laporan Keuangan ${outlet} ${judul} (rumus dari sheet Transaksi)`,
    total,
    kanalTersembunyi: {},
    biaya: KELUAR_RINCI.map((label, i) => ({ key: `keluar_${i}`, label })).filter((b) => total[b.key]?.nilai),
    isian,
  });

  const blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Laporan Harian ${outlet} ${bulan}.xlsx`.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
