"use client";

import { Spinner } from "@/components/memuat";
import { useState } from "react";
import { namaBulan, type Laporan, type Perusahaan } from "@/lib/laporan";
import { isiSheetLaporan } from "@/lib/laporan-excel";

/** Unduh laporan resmi sebagai Excel format Ruma (sheet "Laporan Keuangan"), bisa diimpor kembali. */
export function UnduhExcel({
  l,
  pt,
  internal = false,
}: {
  l: Laporan;
  pt: Perusahaan;
  internal?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      if (l.sumber_excel?.xlsx_base64) {
        const source = l.sumber_excel;
        const bytes = Uint8Array.from(atob(source.xlsx_base64), (c) =>
          c.charCodeAt(0),
        );
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          new Blob([bytes], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        );
        a.download = source.nama_file;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        return;
      }
      const { Workbook } = (await import("exceljs")).default;
      const wb = new Workbook();
      const ws = wb.addWorksheet("Laporan Keuangan");
      isiSheetLaporan(ws, l, pt);
      if (internal) {
        ws.getCell("A10").value = "DRAFT INTERNAL — BELUM DITERBITKAN KE MITRA";
        ws.getCell("A10").font = { bold: true, color: { argb: "FFC75400" } };
      }
      const blob = new Blob([await wb.xlsx.writeBuffer()], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${internal ? "Draft Internal - " : ""}Laporan Keuangan ${l.nama_outlet} ${namaBulan(l.periode)}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      disabled={busy}
      onClick={run}
      className="rounded-xl border border-green-600 bg-white px-3 py-2 text-sm font-semibold text-green-700 disabled:opacity-50"
    >
      {busy ? <><Spinner /> Menyiapkan…</> : "⬇ Excel"}
    </button>
  );
}
