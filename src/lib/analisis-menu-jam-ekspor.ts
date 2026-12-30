// Unduhan Analisis Menu & Jam: Excel (sheet Grafik + data lengkap) dan PDF (grafik + tabel). Hanya di browser.
import { grafikBatang, grafikGaris } from "./grafik-gambar";
import { NAMA_HARI, labelJam, rekapHarian, ringkasJam, type HasilMenuJam } from "./analisis-menu-jam";

export type JenisEkspor = "menu" | "rekap" | "jam";
type Opsi = { jenis: JenisEkspor; data: HasilMenuJam; menuIds: string[]; outletNama: string };

const HIJAU = "FFC5E0B3";
const rpFmt = '"Rp" #,##0';
const tgl = (t: string) => new Date(t + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "2-digit", month: "short" });
const ang = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 1 });
const rp = (n: number) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
const JUDUL: Record<JenisEkspor, string> = { menu: "Kuantitas Penjualan per Menu", rekap: "Rekap Menu Terpilih per Hari", jam: "Jam Ramai Outlet" };

function susun(o: Opsi) {
  const d = o.data;
  if (o.jenis === "menu") {
    const kepala = ["No", "Menu", "Kategori", "Qty", "Transaksi", "Penjualan kotor", ...(d.hpp ? ["HPP"] : []), "Varian"];
    const isi = d.menu.map((m, i) => [i + 1, m.nama, m.kategori, Number(m.qty), Number(m.transaksi), Number(m.omzet), ...(d.hpp ? [Number(m.hpp ?? 0)] : []),
      (m.varian ?? []).filter((v) => v.varian).map((v) => `${v.varian} ${v.qty}`).join("; ")]);
    const gambar = grafikBatang(`Menu terlaris (qty) · ${d.dari} s/d ${d.sampai}`, d.menu.slice(0, 20).map((m) => ({ label: m.nama, nilai: Number(m.qty) })));
    return { kepala, isi, gambar, uang: new Set(d.hpp ? [5, 6] : [5]) };
  }
  if (o.jenis === "rekap") {
    const r = rekapHarian(d, o.menuIds);
    const kepala = ["Tanggal", ...r.kolom.map((k) => k.nama), "Total qty", "Penjualan kotor"];
    const isi: (string | number)[][] = r.baris.map((b) => [tgl(b.tanggal), ...b.qty, b.total, b.omzet]);
    isi.push(["TOTAL", ...r.total, r.totalQty, r.totalOmzet]);
    const gambar = grafikGaris(`Qty per hari · ${d.dari} s/d ${d.sampai}`, r.baris.map((b) => b.tanggal.slice(8)), r.kolom.map((k, i) => ({ nama: k.nama, nilai: r.baris.map((b) => b.qty[i]) })));
    return { kepala, isi, gambar, uang: new Set([r.kolom.length + 2]) };
  }
  const j = ringkasJam(d);
  const kepala = ["Jam", "Jumlah transaksi", "Rata-rata / hari", "Penjualan", "Porsi transaksi"];
  const isi: (string | number)[][] = j.jam.map((x) => [labelJam(x.jam), Number(x.transaksi), Math.round(x.rata * 10) / 10, Number(x.omzet), j.totalTrx ? `${Math.round((Number(x.transaksi) / j.totalTrx) * 1000) / 10}%` : "0%"]);
  const gambar = grafikBatang(`Transaksi per jam · ${d.dari} s/d ${d.sampai}`, j.jam.map((x) => ({ label: labelJam(x.jam), nilai: Number(x.transaksi) })));
  return { kepala, isi, gambar, uang: new Set([3]) };
}

function unduhBlob(blob: Blob, nama: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nama.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function eksporExcelMenuJam(o: Opsi) {
  const { Workbook } = (await import("exceljs")).default;
  const wb = new Workbook();
  const s = susun(o);
  const judul = `${JUDUL[o.jenis]} — ${o.outletNama} (${o.data.dari} s/d ${o.data.sampai})`;
  const wg = wb.addWorksheet("Grafik");
  wg.getCell("A1").value = judul;
  wg.getCell("A1").font = { bold: true, size: 14 };
  const img = wb.addImage({ base64: s.gambar, extension: "png" });
  wg.addImage(img, { tl: { col: 0, row: 2 }, ext: { width: 900, height: o.jenis === "rekap" ? 320 : Math.min(900, 56 + s.isi.length * 26) } });

  const ws = wb.addWorksheet("Data");
  ws.getCell("A1").value = judul;
  ws.getCell("A1").font = { bold: true, size: 13 };
  const kepala = ws.addRow([]);
  ws.addRow(s.kepala).eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HIJAU } };
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    c.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
  });
  void kepala;
  for (const r of s.isi) {
    const row = ws.addRow(r);
    row.eachCell((c, k) => {
      c.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
      if (s.uang.has(k - 1)) c.numFmt = rpFmt;
      else if (typeof c.value === "number") c.numFmt = "#,##0.##";
    });
    if (r[0] === "TOTAL") row.font = { bold: true };
  }
  ws.columns.forEach((c, i) => (c.width = i === 1 && o.jenis !== "rekap" ? 36 : i === 0 ? 16 : 16));
  ws.views = [{ state: "frozen", ySplit: 3 }];

  if (o.jenis === "jam") {
    const wh = wb.addWorksheet("Hari x Jam");
    const jamList = [...new Set(o.data.hari_jam.map((c) => c.jam))].sort((a, b) => a - b);
    wh.addRow(["Rata-rata transaksi per hari (hari × jam)"]).font = { bold: true };
    wh.addRow(["Hari", ...jamList.map(labelJam)]).font = { bold: true };
    const rj = ringkasJam(o.data).hariJam;
    for (const hari of [1, 2, 3, 4, 5, 6, 7]) wh.addRow([NAMA_HARI[hari], ...jamList.map((j) => Math.round((rj.find((c) => c.hari === hari && c.jam === j)?.rata ?? 0) * 10) / 10)]);
    const wt = wb.addWorksheet("Per tanggal");
    wt.addRow(["Tanggal", "Jam", "Transaksi", "Penjualan"]).font = { bold: true };
    for (const c of o.data.tanggal_jam) wt.addRow([c.tanggal, labelJam(c.jam), Number(c.transaksi), Number(c.omzet)]).getCell(4).numFmt = rpFmt;
    wt.columns.forEach((c) => (c.width = 16));
  }
  if (o.jenis === "menu" && o.data.outlets.length > 1) {
    const wo = wb.addWorksheet("Per outlet");
    wo.addRow(["Menu", ...o.data.outlets.map((x) => x.nama), "Total"]).font = { bold: true };
    for (const m of o.data.menu) wo.addRow([m.nama, ...o.data.outlets.map((x) => Number(m.per_outlet?.[x.id] ?? 0)), Number(m.qty)]);
    wo.columns.forEach((c, i) => (c.width = i ? 16 : 36));
  }
  unduhBlob(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${JUDUL[o.jenis]} ${o.outletNama} ${o.data.dari}_${o.data.sampai}.xlsx`);
}

export async function eksporPdfMenuJam(o: Opsi) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const s = susun(o);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.setFontSize(14);
  doc.text(JUDUL[o.jenis], 14, 14);
  doc.setFontSize(9);
  doc.text(`${o.outletNama} · ${o.data.dari} s/d ${o.data.sampai} · transaksi lunas, hari operasional (tutup buku 03.00 WIB)`, 14, 20);
  const lebar = 269;
  const tinggi = o.jenis === "rekap" ? lebar * (320 / 900) : Math.min(150, lebar * ((56 + Math.min(s.isi.length, 24) * 26) / 900));
  doc.addImage(s.gambar, "PNG", 14, 24, lebar, tinggi);
  autoTable(doc, {
    startY: 26 + tinggi,
    head: [s.kepala],
    body: s.isi.map((r) => r.map((v, k) => (typeof v === "number" ? (s.uang.has(k) ? rp(v) : ang(v)) : v))),
    styles: { fontSize: 8, cellPadding: 1.4 },
    headStyles: { fillColor: [197, 224, 179], textColor: 20 },
    didParseCell: (c) => {
      if (c.section === "body" && c.row.raw && (c.row.raw as unknown[])[0] === "TOTAL") c.cell.styles.fontStyle = "bold";
    },
  });
  doc.save(`${JUDUL[o.jenis]} ${o.outletNama} ${o.data.dari}_${o.data.sampai}.pdf`.replace(/[\\/:*?"<>|]/g, "-"));
}
