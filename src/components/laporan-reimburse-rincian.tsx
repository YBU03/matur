import { formatRupiah, formatTanggal } from "@/lib/format";
import { totalReimburse } from "@/lib/laporan-reimburse";
import type { Laporan } from "@/lib/laporan";
export function LaporanReimburseRincian({ laporan: l }: { laporan: Laporan }) {
  if (!l.reimburse?.length) return null;
  return <section className="space-y-3 rounded-xl border border-matur-200 bg-white p-4">
    <h2 className="font-bold">Rincian reimburse belanja mitra</h2>
    <p className="text-xs text-stone-600">Biaya operasional sudah diperhitungkan sebelum bagi hasil. Penggantiannya dibayar bersama transfer laporan, bukan biaya tambahan kedua.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="bg-matur-50"><tr>{["Tanggal", "Keperluan / kategori", "Penerima", "Nominal"].map((s) => <th key={s} className="p-2">{s}</th>)}</tr></thead>
      <tbody>{l.reimburse.map((r) => <tr key={r.id} className="border-b"><td className="whitespace-nowrap p-2">{formatTanggal(r.tanggal)}</td><td className="p-2">{r.keperluan}<div className="text-xs text-stone-500">{r.kategori}</div></td><td className="p-2">{l.transfer[Number(r.penerima_key.split(":")[1]) - 1]?.atas_nama || l.transfer[Number(r.penerima_key.split(":")[1]) - 1]?.keterangan}</td><td className="whitespace-nowrap p-2 text-right tabular-nums">{formatRupiah(r.jumlah)}</td></tr>)}</tbody>
      <tfoot><tr className="font-bold"><td colSpan={3} className="p-2">Total reimburse</td><td className="p-2 text-right">{formatRupiah(totalReimburse(l.reimburse))}</td></tr></tfoot>
    </table></div>
  </section>;
}
