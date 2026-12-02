import {
  outletAnalisis,
  konteksAnalisis,
  kolomPeriode,
} from "./analisis-konteks";
import { akhirEfektif } from "./analisis-periode";
import { rincianCampaign } from "./analisis-campaign";
import {
  seriHarianPenjualan,
  rupiahRingkas,
} from "./analisis-penjualan-visual";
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
  return `${p.dari} — ${p.sampai} · ${p.hari.map((n) => hariPenjualan[n - 1]).join(", ")} · ${p.semua_jam ? "Semua jam" : `${p.jam_mulai} sampai sebelum ${p.jam_selesai} WIB`} · Kanal ${p.kanal || "semua"} · ${p.hanya_campaign ? "Hanya transaksi campaign pilihan" : p.promo ? "Promo ID " + p.promo : "Seluruh penjualan"} · Hari operasional mulai 03.00 WIB`;
}
export function keteranganCampaign(p: PaketAnalisis) {
  const ids = p.filter.campaign_ids ?? [];
  const nama = ids.length
    ? ids
        .map((id) => p.data.promo_pilihan.find((c) => c.id === id)?.nama ?? id)
        .join(", ")
    : "Semua campaign";
  const status = p.data.periode;
  return `Campaign rincian: ${nama}. ${status?.belum_selesai ? `Periode belum selesai; data sampai ${status.efektif_sampai ?? "belum dimulai"}, hari ${status.hari_ini} masih berjalan. Tanggal mendatang tidak dihitung.` : ""}`;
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
    for (const [i, p] of paket.entries()) {
      const sh = w.addWorksheet(
        paket.length === 1 ? "Data penjualan" : i ? "Periode B" : "Periode A",
      );
      sh.addRow([p.label]);
      for (const row of konteksAnalisis(p)) {
        const r = sh.addRow(row);
        r.alignment = { wrapText: true, vertical: "top" };
        r.height = Math.min(
          409,
          15 * Math.ceil(Math.max(row[0].length, row[1].length) / 22),
        );
      }
      sh.addRow([judul]);
      sh.addRow([uraianFilter(p.filter)]);
      sh.addRow([keteranganCampaign(p)]);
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
    for (const [i, p] of paket.entries()) {
      const sh = w.addWorksheet(`Campaign ${i ? "B" : "A"}`);
      sh.addRow([p.label]);
      for (const row of konteksAnalisis(p)) {
        const r = sh.addRow(row);
        r.alignment = { wrapText: true, vertical: "top" };
        r.height = Math.min(
          409,
          15 * Math.ceil(Math.max(row[0].length, row[1].length) / 22),
        );
      }
      sh.addRow([keteranganCampaign(p)]);
      sh.addRow([
        "Jumlah item dan total bayar adalah seluruh keranjang transaksi campaign, bukan hanya menu diskon. Satu transaksi dihitung sekali.",
      ]);
      sh.addRow([
        "Campaign",
        "Transaksi",
        "Item keranjang",
        "Kotor (Rp)",
        "Diskon promo (Rp)",
        "Total bayar (Rp)",
      ]);
      for (const r of rincianCampaign(p.data, p.filter))
        sh.addRow([r.nama, r.trx, r.qty, r.kotor, r.diskon, r.bersih]);
      sh.columns.forEach((c) => (c.width = 26));
      const m = w.addWorksheet(`Menu campaign ${i ? "B" : "A"}`);
      m.addRow([p.label]);
      for (const row of konteksAnalisis(p)) {
        const r = m.addRow(row);
        r.alignment = { wrapText: true, vertical: "top" };
        r.height = Math.min(
          409,
          15 * Math.ceil(Math.max(row[0].length, row[1].length) / 28),
        );
      }
      m.addRow([
        "Seluruh item keranjang transaksi campaign; impor tanpa rincian tidak dipecah atau ditebak.",
      ]);
      m.addRow(["Campaign", "Menu", "Jumlah item"]);
      for (const r of p.data.campaign_menu ?? [])
        m.addRow([r.nama, r.menu, r.qty]);
      m.columns.forEach((c) => (c.width = 35));
    }
    if (paket.length === 2) {
      const sh = w.addWorksheet("Perbandingan A-B");
      sh.addRow([judul]);
      for (const [i, p] of paket.entries())
        for (const [k, v] of konteksAnalisis(p)) {
          const r = sh.addRow([`${i ? "B" : "A"} · ${k}`, v]);
          r.alignment = { wrapText: true, vertical: "top" };
          r.height = Math.min(409, 15 * Math.ceil(v.length / 25));
        }
      sh.addRow(["A", uraianFilter(paket[0].filter)]);
      sh.addRow(["B", uraianFilter(paket[1].filter)]);
      const header = sh.addRow([
        "Metrik",
        kolomPeriode(paket[0]),
        kolomPeriode(paket[1]),
        "Selisih B-A",
        "Perubahan (%)",
      ]);
      header.alignment = { wrapText: true, vertical: "middle" };
      header.height = 85;
      header.font = { bold: true };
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
    const doc = new jsPDF({ orientation: "landscape", compress: true });
    const fmt = (v: number) =>
      v.toLocaleString("id-ID", { maximumFractionDigits: 2 });
    const heading = (title: string, sub: string) => {
      doc.setFillColor(48, 32, 22);
      doc.rect(0, 0, 297, 30, "F");
      doc.setTextColor(255);
      doc.setFontSize(17);
      doc.text(title, 14, 13);
      doc.setFontSize(8);
      doc.text(doc.splitTextToSize(sub, 265), 14, 20);
      doc.setTextColor(40);
    };
    heading("Cakupan laporan penjualan", outletAnalisis(paket[0]));
    autoTable(doc, {
      startY: 38,
      head: [["Keterangan", ...paket.map((p) => p.label)]],
      body: konteksAnalisis(paket[0]).map(([k, v], n) => [
        k,
        v,
        ...(paket.length === 2 ? [konteksAnalisis(paket[1])[n][1]] : []),
      ]),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [180, 83, 9] },
      margin: { bottom: 24 },
      showHead: "everyPage",
    });
    doc.addPage();
    if (paket.length === 2) {
      heading(
        "Perbandingan penjualan",
        "A: " + paket[0].label + " | B: " + paket[1].label,
      );
      let y = 44;
      for (const [i, p] of paket.entries()) {
        doc.setFontSize(9);
        doc.text(
          doc.splitTextToSize(
            `${i ? "B" : "A"}: ${uraianFilter(p.filter)}`,
            265,
          ),
          14,
          y,
        );
        y += 16;
      }
      doc.setFontSize(8);
      doc.text(
        paket.some((p) => p.data.periode?.belum_selesai)
          ? "Periode belum selesai. Tanggal mendatang tidak dihitung; lihat tanggal efektif pada ringkasan masing-masing periode."
          : "Periode historis sesuai filter yang dipilih.",
        14,
        76,
      );
      const max = Math.max(1, ...paket.map((p) => p.data.ringkasan.bersih));
      doc.setFontSize(12);
      doc.text("Penjualan bersih", 14, 84);
      paket.forEach((p, i) => {
        doc.setFontSize(10);
        doc.text(i ? "B" : "A", 14, 99 + i * 20);
        doc.setFillColor(i ? 245 : 37, i ? 158 : 99, i ? 11 : 235);
        doc.rect(
          24,
          90 + i * 20,
          (Math.max(0, p.data.ringkasan.bersih) / max) * 180,
          12,
          "F",
        );
        doc.text("Rp " + fmt(p.data.ringkasan.bersih), 214, 99 + i * 20);
      });
      const a = paket[0].data.ringkasan.bersih,
        b = paket[1].data.ringkasan.bersih;
      doc.text(
        `Selisih B-A: Rp ${fmt(b - a)} | ${a ? fmt(((b - a) / a) * 100) + "%" : "Basis A nol"}`,
        14,
        143,
      );
      paket.forEach((p, i) =>
        doc.text(
          `${i ? "B" : "A"}: ${p.data.hari} hari terpilih | ${fmt(p.data.ringkasan.trx)} transaksi | Rp ${fmt(p.data.hari ? p.data.ringkasan.bersih / p.data.hari : 0)} / hari`,
          14,
          155 + i * 10,
        ),
      );
      doc.setFontSize(9);
      doc.text(
        "Perubahan bukan bukti sebab-akibat promo semata. Samakan hari, jam, outlet, dan kanal.",
        14,
        188,
      );
      doc.addPage();
    }
    for (const [i, p] of paket.entries()) {
      if (i) doc.addPage();
      heading(judul, p.label);
      doc.setFontSize(8);
      doc.text(doc.splitTextToSize(uraianFilter(p.filter), 265), 14, 38);
      const outlet = p.filter.outlet
        ? p.data.outlet.find((o) => o.id === p.filter.outlet)?.nama
        : "Semua outlet sesuai akses";
      doc.text(
        doc.splitTextToSize(
          `Outlet: ${outlet}. Impor tanpa jam dikecualikan: ${p.data.tanpa_jam}. Tanpa rincian jumlah: ${p.data.ringkasan.tanpa_qty}.`,
          265,
        ),
        14,
        51,
      );
      const r = p.data.ringkasan;
      [
        ["Penjualan kotor", "Rp " + fmt(r.kotor)],
        ["Diskon", "Rp " + fmt(r.diskon)],
        ["Penjualan bersih", "Rp " + fmt(r.bersih)],
        ["Transaksi / item", fmt(r.trx) + " / " + fmt(r.qty)],
      ].forEach(([k, v], n) => {
        const x = 14 + n * 68;
        doc.setFillColor(255, 247, 230);
        doc.roundedRect(x, 61, 64, 24, 3, 3, "F");
        doc.setFontSize(8);
        doc.text(k, x + 4, 69);
        doc.setFontSize(12);
        doc.text(v, x + 4, 79);
      });
      const daily = seriHarianPenjualan(p.data, {
          ...p.filter,
          sampai: akhirEfektif(p),
        }),
        max = Math.max(1, ...daily.map((d) => d.bersih));
      doc.setFontSize(11);
      doc.text("Tren penjualan bersih", 14, 98);
      doc.setDrawColor(220);
      doc.line(28, 155, 280, 155);
      doc.line(28, 108, 28, 155);
      doc.setFontSize(7);
      doc.text(rupiahRingkas(max), 14, 110);
      doc.text("0", 20, 155);
      doc.setDrawColor(37, 99, 235);
      daily.forEach((d, n) => {
        const x = 28 + (daily.length > 1 ? n / (daily.length - 1) : 0) * 250,
          y = 155 - (Math.max(0, d.bersih) / max) * 45;
        if (n) {
          const prev = daily[n - 1];
          doc.line(
            28 + ((n - 1) / Math.max(1, daily.length - 1)) * 250,
            155 - (Math.max(0, prev.bersih) / max) * 45,
            x,
            y,
          );
        } else doc.circle(x, y, 0.7, "F");
      });
      doc.setTextColor(60);
      doc.text(p.filter.dari, 28, 162);
      doc.text(p.filter.sampai, 255, 162);
      doc.setFontSize(10);
      doc.text("Kontribusi promo - berdasarkan penjualan bersih", 14, 175);
      const share =
        r.bersih > 0 ? Math.min(1, Math.max(0, r.promo_bersih / r.bersih)) : 0;
      doc.setFillColor(37, 99, 235);
      doc.rect(14, 180, 265, 7, "F");
      doc.setFillColor(245, 158, 11);
      doc.rect(14, 180, 265 * share, 7, "F");
      doc.setFontSize(8);
      doc.text(
        `Promo: Rp ${fmt(r.promo_bersih)} (${fmt(share * 100)}%) | ${fmt(r.promo_trx)} transaksi`,
        14,
        194,
      );
      doc.text(
        `Nonpromo: Rp ${fmt(r.bersih - r.promo_bersih)} | ${fmt(r.trx - r.promo_trx)} transaksi`,
        155,
        194,
      );
      doc.addPage();
      heading("Ringkasan angka", p.label);
      doc.setFontSize(8);
      doc.text(doc.splitTextToSize(keteranganCampaign(p), 265), 14, 37);
      autoTable(doc, {
        startY: 57,
        head: [["Metrik", "Nilai"]],
        body: Object.entries(metrikPenjualan(p.data)).map(([k, v]) => [
          k,
          fmt(v),
        ]),
        margin: { bottom: 24 },
        styles: { fontSize: 8 },
        headStyles: { fillColor: [180, 83, 9] },
      });
    }
    if (paket.length === 2) {
      doc.addPage();
      doc.setFontSize(16);
      doc.text("Perbandingan periode A - B", 14, 16);
      doc.setFontSize(9);
      doc.text(doc.splitTextToSize(outletAnalisis(paket[0]), 265), 14, 24);
      const a = metrikPenjualan(paket[0].data),
        b = metrikPenjualan(paket[1].data);
      const fmt = (v: number) =>
        v.toLocaleString("id-ID", { maximumFractionDigits: 2 });
      autoTable(doc, {
        startY: 38,
        head: [
          [
            "Metrik",
            kolomPeriode(paket[0]),
            kolomPeriode(paket[1]),
            "Selisih B-A",
            "Perubahan",
          ],
        ],
        body: (Object.keys(a) as (keyof typeof a)[]).map((k) => [
          k,
          fmt(a[k]),
          fmt(b[k]),
          fmt(b[k] - a[k]),
          a[k] ? fmt(((b[k] - a[k]) / a[k]) * 100) + "%" : "Basis A nol",
        ]),
        margin: { bottom: 24 },
        styles: { fontSize: 9 },
        headStyles: { fillColor: [180, 83, 9] },
      });
    }
    for (const p of paket) {
      doc.addPage();
      heading("Rincian kontribusi campaign", p.label);
      doc.setFontSize(8);
      doc.text(doc.splitTextToSize(keteranganCampaign(p), 265), 14, 38);
      doc.text(
        "Item dan total bayar mencakup seluruh keranjang transaksi campaign. Satu transaksi dihitung sekali.",
        14,
        54,
      );
      autoTable(doc, {
        startY: 60,
        head: [
          [
            "Campaign",
            "Transaksi",
            "Item keranjang",
            "Kotor (Rp)",
            "Diskon promo (Rp)",
            "Total bayar (Rp)",
          ],
        ],
        body: rincianCampaign(p.data, p.filter).map((r) => [
          r.nama,
          fmt(r.trx),
          fmt(r.qty),
          fmt(r.kotor),
          fmt(r.diskon),
          fmt(r.bersih),
        ]),
        margin: { bottom: 24 },
        styles: { fontSize: 8 },
        headStyles: { fillColor: [180, 83, 9] },
        showHead: "everyPage",
      });
      doc.addPage();
      heading("Menu dalam transaksi campaign", p.label);
      doc.setFontSize(8);
      doc.text(
        "Seluruh item keranjang; impor tanpa rincian menu tidak dipecah atau ditebak.",
        14,
        38,
      );
      autoTable(doc, {
        startY: 45,
        head: [["Campaign", "Menu", "Jumlah item"]],
        body: (p.data.campaign_menu ?? []).map((r) => [
          r.nama,
          r.menu,
          fmt(r.qty),
        ]),
        margin: { bottom: 24 },
        styles: { fontSize: 8 },
        headStyles: { fillColor: [180, 83, 9] },
        showHead: "everyPage",
      });
    }
    for (const p of paket) {
      doc.addPage();
      doc.setFontSize(12);
      doc.text(
        `${p.label} - Rincian transaksi lunas (${p.data.jumlah})`,
        14,
        15,
      );
      autoTable(doc, {
        startY: 23,
        head: [kolom],
        body: rows(p.data),
        styles: { fontSize: 7, overflow: "linebreak" },
        headStyles: { fillColor: [180, 83, 9] },
        margin: { top: 14, bottom: 24 },
        showHead: "everyPage",
      });
    }
    const total = doc.getNumberOfPages();
    for (let n = 1; n <= total; n++) {
      doc.setPage(n);
      doc.setFontSize(8);
      doc.setTextColor(100);
      const outlet = outletAnalisis(paket[0]);
      const shortOutlet =
        outlet.length > 95
          ? `Gabungan ${paket[0].data.outlet.length} outlet (daftar lengkap pada Cakupan laporan)`
          : outlet;
      const footer = `${shortOutlet} | ${paket.map((p, i) => `${paket.length === 2 ? (i ? "B" : "A") + ": " : ""}${p.filter.dari} - ${p.filter.sampai}`).join(" | ")}`;
      doc.setFontSize(7);
      doc.text(doc.splitTextToSize(footer, 265), 14, 198);
      doc.text(`Matoer | ${n} / ${total}`, 280, 207, { align: "right" });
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
