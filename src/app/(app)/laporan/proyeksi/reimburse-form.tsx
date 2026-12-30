"use client";
import { formatRupiah } from "@/lib/format";
import { totalReimburse, type ReimburseMitra } from "@/lib/laporan-reimburse";
import type { Transfer } from "@/lib/laporan";
export function ReimburseForm({ rows, onChange, kategori, transfer, bulan }: {
  rows: ReimburseMitra[]; onChange: (rows: ReimburseMitra[]) => void;
  kategori: string[]; transfer: Transfer[]; bulan: string;
}) {
  const update = (id: string, patch: Partial<ReimburseMitra>) => onChange(rows.map((r) => r.id === id ? { ...r, ...patch } : r));
  const cls = "mt-1 w-full rounded-lg border border-stone-300 bg-white p-2 text-sm";
  return <section className="space-y-4 rounded-2xl border border-matur-200 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold">Reimburse belanja mitra</h2><p className="text-xs text-stone-600">Belanja yang ditalangi mitra. Penggantian ditambahkan ke transfer bagi hasil.</p></div>
      <button type="button" disabled={rows.length >= 100 || !transfer.length} className="rounded-lg bg-matur-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
        onClick={() => onChange([...rows, { id: crypto.randomUUID(), tanggal: "", keperluan: "", jumlah: 0, kategori: "", penerima_key: transfer.length === 1 ? "transfer:1" : "", penerima_nama: transfer.length === 1 ? (transfer[0].atas_nama || transfer[0].keterangan) : "", sudah_tercatat: false }])}>+ Tambah belanja</button>
    </div>
    {!transfer.length && <p className="rounded-lg bg-amber-50 p-3 text-sm">Lengkapi skema atau penerima transfer laporan terlebih dahulu agar reimburse dapat diarahkan ke mitra yang tepat.</p>}
    {rows.map((r, index) => <fieldset key={r.id} className="space-y-3 rounded-xl border p-3">
      <legend className="px-1 text-sm font-semibold">Belanja {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs">Tanggal belanja<input aria-label={`Tanggal belanja ${index + 1}`} type="date" min={`${bulan}-01`} max={`${bulan}-${new Date(Number(bulan.slice(0,4)), Number(bulan.slice(5,7)), 0).getDate()}`} value={r.tanggal} onChange={(e) => update(r.id, { tanggal: e.target.value })} className={cls} /></label>
        <label className="text-xs">Keperluan<input maxLength={200} placeholder="Contoh: isi gas" value={r.keperluan} onChange={(e) => update(r.id, { keperluan: e.target.value })} className={cls} /></label>
        <label className="text-xs">Nominal (Rp)<input type="number" inputMode="numeric" min="1" step="1" placeholder="22000" value={r.jumlah || ""} onChange={(e) => update(r.id, { jumlah: Number(e.target.value) })} className={cls} /></label>
        <label className="text-xs">Kategori operasional<select value={r.kategori} onChange={(e) => update(r.id, { kategori: e.target.value })} className={cls}><option value="">Pilih kategori</option>{kategori.map((k) => <option key={k}>{k}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 text-xs">Penerima penggantian<select value={r.penerima_key} onChange={(e) => { const t = transfer[Number(e.target.value.split(":")[1]) - 1]; update(r.id, { penerima_key: e.target.value, penerima_nama: t?.atas_nama || t?.keterangan || "" }); }} className={cls}><option value="">Pilih mitra</option>{transfer.map((t, i) => <option key={i} value={`transfer:${i + 1}`}>{t.atas_nama || t.keterangan} · {t.keterangan}</option>)}</select></label>
        <button type="button" className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-700" onClick={() => onChange(rows.filter((x) => x.id !== r.id))}>Hapus baris</button>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={r.sudah_tercatat} onChange={(e) => update(r.id, { sudah_tercatat: e.target.checked })} />Sudah masuk biaya operasional laporan ini</label>
      <p className="text-xs text-stone-600">{r.sudah_tercatat ? "Biaya tidak ditambahkan lagi. Pastikan nominalnya sudah termasuk dalam kategori di atas." : "Nominal ini otomatis ditambahkan ke kategori operasional di atas dan mengurangi laba sebelum bagi hasil. Tidak mengambil uang laci kasir."}</p>
    </fieldset>)}
    <div className="flex justify-between rounded-xl bg-matur-50 p-3 text-sm font-semibold"><span>Total penggantian mitra</span><span>{formatRupiah(totalReimburse(rows))}</span></div>
    <p className="text-xs text-stone-500">Simpan draft, periksa pratinjau, lalu terbitkan melalui alur laporan biasa. Reimburse bulan ini tidak disalin ke bulan berikutnya.</p>
  </section>;
}
