import {
  hariPenjualan,
  metrikPenjualan,
  type AnalisisPenjualan,
  type FilterPenjualan,
} from "./analisis-penjualan";
export type PaketAnalisis = {
  filter: FilterPenjualan;
  data: AnalisisPenjualan;
  label: string;
};
export function uraianFilter(p: FilterPenjualan) {
  return `${p.dari} — ${p.sampai} · ${p.hari.map((n) => hariPenjualan[n - 1]).join(", ")} · ${p.semua_jam ? "Semua jam" : `${p.jam_mulai} sampai sebelum ${p.jam_selesai} WIB`} · Kanal ${p.kanal || "semua"} · ${p.promo ? "Promo ID " + p.promo : "Semua transaksi"} · Hari operasional mulai 03.00 WIB`;
}
export async function eksporAnalisis(
  jenis: "excel" | "pdf",
  paket: PaketAnalisis[],
) {
  const judul = "Analisis Penjualan Matoer";
  const kolom = [
    "Tanggal operasional",
    "Waktu WIB",
    "No struk",
    "Outlet",
    "Kanal",
    "Menu / item",
    "Jumlah item",
    "Kotor (Rp)",
    "Diskon (Rp)",
    "Bersih / total bayar (Rp)",
    "Promo / voucher",
    "Diskon promo (Rp)",
  ];
  const rows = (d: AnalisisPenjualan) =>
    d.baris.map((t) => [
      t.tanggal,
      t.tanpa_jam
        ? "Jam tidak tersedia"
        : new Date(t.waktu).toLocaleString("id-ID", {
            timeZone: "Asia/Jakarta",
          }),
      t.nomor,
      t.outlet,
      t.kanal,
      t.item ?? "Rincian tidak tersedia",
      t.qty ?? "Tidak tersedia",
      t.kotor,
      t.diskon,
      t.bersih,
      t.promo ?? "Tanpa promo",
      t.diskon_promo,
    ]);
  if (jenis === "excel") {
    const { Workbook } = await import("exceljs");
    const w = new Workbook();
    w.creator = "Matoer";
    for (const p of paket) {
      const sh = w.addWorksheet(p.label);
      sh.addRow([judul]);
      sh.addRow([uraianFilter(p.filter)]);
      sh.addRow([
        "Outlet",
        p.filter.outlet
          ? p.data.outlet.find((o) => o.id === p.filter.outlet)?.nama
          : "Semua outlet sesuai akses",
      ]);
      sh.addRow(["Impor tanpa jam dikecualikan", p.data.tanpa_jam]);
      sh.addRow([
        "Transaksi tanpa rincian jumlah item",
        p.data.ringkasan.tanpa_qty,
      ]);
      for (const [k, v] of Object.entries(metrikPenjualan(p.data)))
        sh.addRow([k, v]);
      sh.addRow([]);
      const h = sh.addRow(kolom);
      h.font = { bold: true };
      for (const r of rows(p.data)) sh.addRow(r);
      sh.views = [{ state: "frozen", ySplit: h.number }];
      sh.columns.forEach((c, i) => {
        c.width = i === 5 ? 55 : 23;
      });
      for (const n of [8, 9, 10, 12]) sh.getColumn(n).numFmt = "#,##0.00";
    }
    if (paket.length === 2) {
      const sh = w.addWorksheet("Perbandingan A-B");
      sh.addRow([judul]);
      sh.addRow(["A", uraianFilter(paket[0].filter)]);
      sh.addRow(["B", uraianFilter(paket[1].filter)]);
      sh.addRow([
        "Metrik",
        "Periode A",
        "Periode B",
        "Selisih B-A",
        "Perubahan (%)",
      ]);
      const a = metrikPenjualan(paket[0].data),
        b = metrikPenjualan(paket[1].data);
      for (const k of Object.keys(a) as (keyof typeof a)[])
        sh.addRow([
          k,
          a[k],
          b[k],
          b[k] - a[k],
          a[k] ? ((b[k] - a[k]) / a[k]) * 100 : "Basis A nol",
        ]);
      sh.columns.forEach((c) => {
        c.width = 28;
      });
    }
    const blob = new Blob([await w.xlsx.writeBuffer()], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    unduh(blob, "analisis-penjualan.xlsx");
  } else {
    const { jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF({ orientation: "landscape" });
    for (const [i, p] of paket.entries()) {
      if (i) doc.addPage();
      doc.setFontSize(16);
      doc.text(`${judul} · ${p.label}`, 14, 16);
      doc.setFontSize(9);
      doc.text(doc.splitTextToSize(uraianFilter(p.filter), 265), 14, 24);
      doc.text(
        `Outlet: ${p.filter.outlet ? p.data.outlet.find((o) => o.id === p.filter.outlet)?.nama : "Semua outlet sesuai akses"}. Impor tanpa jam dikecualikan: ${p.data.tanpa_jam}. Tanpa rincian jumlah: ${p.data.ringkasan.tanpa_qty}.`,
        14,
        40,
      );
      autoTable(doc, {
        startY: 46,
        head: [["Metrik", "Nilai"]],
        body: Object.entries(metrikPenjualan(p.data)).map(([k, v]) => [
          k,
          Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 }),
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [180, 83, 9] },
      });
      doc.addPage();
      doc.text(
        `${p.label} · Rincian transaksi lunas (${p.data.jumlah})`,
        14,
        15,
      );
      autoTable(doc, {
        startY: 21,
        head: [kolom],
        body: rows(p.data),
        styles: { fontSize: 7, overflow: "linebreak" },
        headStyles: { fillColor: [180, 83, 9] },
      });
    }
    if (paket.length === 2) {
      doc.addPage();
      doc.setFontSize(16);
      doc.text("Perbandingan periode A - B", 14, 16);
      const a = metrikPenjualan(paket[0].data),
        b = metrikPenjualan(paket[1].data);
      const fmt = (v: number) =>
        v.toLocaleString("id-ID", { maximumFractionDigits: 2 });
      autoTable(doc, {
        startY: 24,
        head: [
          ["Metrik", "Periode A", "Periode B", "Selisih B-A", "Perubahan"],
        ],
        body: (Object.keys(a) as (keyof typeof a)[]).map((k) => [
          k,
          fmt(a[k]),
          fmt(b[k]),
          fmt(b[k] - a[k]),
          a[k] ? fmt(((b[k] - a[k]) / a[k]) * 100) + "%" : "Basis A nol",
        ]),
        styles: { fontSize: 9 },
        headStyles: { fillColor: [180, 83, 9] },
      });
      const maksimum = Math.max(
        1,
        a["Penjualan bersih"],
        b["Penjualan bersih"],
      );
      doc.setFontSize(10);
      doc.text("Penjualan bersih", 14, 161);
      for (const [i, v] of [
        a["Penjualan bersih"],
        b["Penjualan bersih"],
      ].entries()) {
        doc.text(i ? "B" : "A", 14, 172 + i * 10);
        doc.setFillColor(245, 158, 11);
        doc.rect(23, 167 + i * 10, (160 * v) / maksimum, 6, "F");
        doc.text(fmt(v), 190, 172 + i * 10);
      }
      doc.setFontSize(8);
      doc.text(
        "Bandingkan juga rata-rata per hari. Perubahan bukan bukti sebab-akibat promo semata.",
        14,
        196,
      );
    }
    doc.save("analisis-penjualan.pdf");
  }
}
function unduh(blob: Blob, nama: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nama;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
