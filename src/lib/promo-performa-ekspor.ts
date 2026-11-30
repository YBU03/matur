import {
  CATATAN_PERFORMA,
  ringkasPerforma,
  type DataPerforma,
} from "./promo-performa";
import { formatRupiah as rp } from "./format";
export function tabelPerforma(data: DataPerforma) {
  const r = ringkasPerforma(data.transaksi);
  return [
    {
      nama: "Ringkasan",
      head: ["Metrik", "Nilai"],
      rows: [
        ["Transaksi lunas", r.aktif.length],
        ["Nilai normal keranjang", r.normal],
        ["Diskon promo", r.diskon],
        ["Total bayar keranjang", r.bayar],
        ["Unit kuota terpakai", r.unit],
        ["Transaksi belum rinci", r.belumRinci],
      ],
    },
    {
      nama: "Harian",
      head: [
        "Tanggal operasional",
        "Transaksi lunas",
        "Diskon promo",
        "Total bayar keranjang",
      ],
      rows: r.harian.map((d) => [d.tanggal, d.transaksi, d.diskon, d.bayar]),
    },
    {
      nama: "Rincian Menu",
      head: [
        "Menu",
        "Item",
        "Nilai normal",
        "Alokasi diskon promo",
        "Nilai setelah promo",
      ],
      rows: r.menus.map((m) => [m.nama, m.qty, m.normal, m.diskon, m.bersih]),
    },
    {
      nama: "Kuota",
      head: [
        "Tanggal",
        "Campaign",
        "Outlet kuota",
        "Kelompok",
        "Satuan",
        "Target saat ini",
        "Terpakai",
        "Sisa",
        "Terpenuhi %",
        "Jam terpenuhi WIB",
      ],
      rows: data.kuota.map((k) => [
        k.tanggal,
        k.promo,
        k.outlet,
        k.menu ?? "Gabungan",
        k.cakupan === "transaksi" ? "transaksi" : "item",
        Number(k.kuota),
        Number(k.terpakai),
        Math.max(k.kuota - k.terpakai, 0),
        Math.min(100, (k.terpakai / k.kuota) * 100),
        k.habis_at
          ? new Date(k.habis_at).toLocaleString("id-ID", {
              timeZone: "Asia/Jakarta",
            })
          : "",
      ]),
    },
    {
      nama: "Transaksi",
      head: [
        "Waktu WIB",
        "Tanggal operasional",
        "Nomor",
        "Outlet",
        "Campaign",
        "Status",
        "Unit kuota",
        "Satuan",
        "Normal keranjang",
        "Diskon promo",
        "Total bayar keranjang",
      ],
      rows: data.transaksi.map((t) => [
        new Date(t.waktu).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }),
        t.tanggal,
        t.nomor,
        t.outlet,
        t.promo,
        t.status,
        Number(t.qty),
        t.cakupan === "transaksi" ? "transaksi" : "item",
        Number(t.subtotal),
        Number(t.diskon),
        Number(t.total),
      ]),
    },
  ];
}
export async function eksporPerforma(
  jenis: "pdf" | "excel",
  data: DataPerforma,
  filter: string,
) {
  const tables = tabelPerforma(data),
    name = "Performa Campaign Promo";
  if (jenis === "excel") {
    const { Workbook } = (await import("exceljs")).default;
    const wb = new Workbook();
    wb.creator = "Matoer";
    for (const table of tables) {
      const ws = wb.addWorksheet(table.nama);
      ws.addRow([name]);
      ws.addRow([filter]);
      ws.addRow([CATATAN_PERFORMA]);
      ws.mergeCells(3, 1, 3, table.head.length);
      ws.getRow(3).height = 105;
      ws.getCell("A3").alignment = { wrapText: true, vertical: "top" };
      ws.addRow(table.head).font = { bold: true };
      for (const row of table.rows) ws.addRow(row);
      ws.views = [{ state: "frozen", ySplit: 4 }];
      ws.columns.forEach((c, i) => {
        c.width = i === 0 ? 30 : 24;
      });
      ws.eachRow((row, n) => {
        if (n > 4)
          row.eachCell((c) => {
            if (typeof c.value === "number") c.numFmt = "#,##0.##";
          });
      });
    }
    const { unduhExcel } = await import("./gudang-laporan-excel");
    await unduhExcel(wb, `${name} ${filter}`);
    return;
  }
  const { jsPDF } = await import("jspdf"),
    { default: autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape" });
  const r = ringkasPerforma(data.transaksi);
  doc.setFillColor(255, 248, 233);
  doc.rect(0, 0, 297, 48, "F");
  doc.setTextColor(65, 34, 10);
  doc.setFontSize(20);
  doc.setFont("helvetica", "bold");
  doc.text(name, 14, 18);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(doc.splitTextToSize(filter, 265), 14, 26);
  doc.text(
    `${r.aktif.length} transaksi lunas  |  Diskon ${rp(r.diskon)}  |  Bayar keranjang ${rp(r.bayar)}`,
    14,
    40,
  );
  doc.setFontSize(9);
  doc.text("Total bayar keranjang per hari", 14, 59);
  const days = r.harian.slice(-30),
    max = Math.max(1, ...days.map((d) => d.bayar));
  const barW = 117 / Math.max(1, days.length);
  days.forEach((d, i) => {
    const height = (45 * d.bayar) / max;
    doc.setFillColor(255, 150, 0);
    const width = Math.min(12, Math.max(1, barW - 1));
    const x = 16 + i * barW + (barW - width) / 2;
    doc.rect(x, 112 - height, width, height, "F");
    if (days.length <= 6) {
      doc.setFontSize(7);
      doc.setTextColor(90);
      doc.text(d.tanggal.slice(5), x + width / 2, 116, { align: "center" });
      doc.text(rp(d.bayar), x + width / 2, 110 - height, { align: "center" });
    }
  });
  doc.setTextColor(65, 34, 10);
  doc.setFontSize(9);
  doc.text("Menu paling banyak mendapat promo", 155, 59);
  const top = r.menus.slice(0, 5),
    maximum = Math.max(1, ...top.map((m) => m.qty));
  top.forEach((m, i) => {
    const y = 68 + i * 10;
    doc.setFontSize(8);
    doc.text(doc.splitTextToSize(m.nama, 95)[0], 155, y);
    doc.text(`${m.qty} item`, 281, y, { align: "right" });
    doc.setFillColor(255, 150, 0);
    doc.rect(155, y + 2, (126 * m.qty) / maximum, 2, "F");
  });
  doc.setTextColor(90);
  doc.setFontSize(8);
  doc.text(
    days.length
      ? `${days[0].tanggal} - ${days.at(-1)!.tanggal} | Skala maksimum ${rp(max)} | Grafik maksimal 30 hari terakhir; tabel harian memuat seluruh periode.`
      : "Belum ada transaksi lunas.",
    14,
    119,
  );
  doc.text(doc.splitTextToSize(CATATAN_PERFORMA, 265), 14, 132);
  if (r.belumRinci)
    doc.text(
      `${r.belumRinci} transaksi belum memiliki rincian historis yang cocok; tidak diperkirakan memakai harga sekarang.`,
      14,
      173,
    );
  for (const table of tables) {
    doc.addPage();
    doc.setFontSize(14);
    doc.setTextColor(65, 34, 10);
    doc.text(table.nama, 14, 17);
    doc.setFontSize(8);
    doc.text(doc.splitTextToSize(filter, 265), 14, 23);
    autoTable(doc, {
      startY: 34,
      head: [table.head],
      body: table.rows.length
        ? table.rows.map((row) =>
            row.map((v, i) =>
              typeof v === "number"
                ? /nilai|diskon|bayar|normal keranjang/i.test(table.head[i]) ||
                  (table.nama === "Ringkasan" &&
                    /nilai|diskon|bayar/i.test(String(row[0])))
                  ? rp(v)
                  : v.toLocaleString("id-ID", { maximumFractionDigits: 2 })
                : v,
            ),
          )
        : [["Belum ada data."]],
      theme: "striped",
      styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: [255, 238, 203], textColor: [65, 34, 10] },
      margin: { top: 16, bottom: 16, left: 14, right: 14 },
    });
  }
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setTextColor(110);
    doc.setFontSize(8);
    doc.text(`Matoer | ${name} | ${i}/${doc.getNumberOfPages()}`, 14, 202);
  }
  const { unduh } = await import("./pdf-kop");
  unduh(doc, `${name} ${filter}`);
}
