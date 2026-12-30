"use client";

// Tampilan "Rinci (format akunting)" Catatan Harian — sama dengan Excel akunting: tanggal + Full Shift + penjualan
// per kanal, lalu setiap pengeluaran satu baris (nominal di kolom kategorinya), grup, marketing per penerima, subtotal.
// Hanya tampilan; klik item pengeluaran membuka formnya. Angka tetap dari sumber yang sama.
import { useMemo } from "react";
import type { Manual } from "@/lib/harian";
import { JUAL_RINCI, KELUAR_RINCI, susunRinci, type BiayaRinci } from "@/lib/catatan-rinci";
import type { Biaya, Hari, ProdukKeluar } from "./catatan-view";

const rp = (n: number | null | undefined) => (n ? Math.round(n).toLocaleString("id-ID") : "");
const tgl = (t: string) => new Date(t + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
const th = "border border-stone-300 bg-[#c5e0b3] px-2 py-1.5 text-center font-bold";
const td = "border-x border-stone-200 px-2 py-1";

export function TabelRinci({ hari, manual, biaya, kategori, produk, onPengeluaran, sembunyiKosong }: {
  hari: Hari[]; manual: Manual[]; biaya: Biaya[]; kategori: { id: string; nama: string }[]; produk: ProdukKeluar[];
  onPengeluaran: (tanggal: string, item?: Biaya) => void; sembunyiKosong: boolean;
}) {
  const blok = useMemo(() => susunRinci(hari, manual, biaya as BiayaRinci[], kategori, produk), [hari, manual, biaya, kategori, produk]);
  // kolom pengeluaran yang tidak pernah terisi bulan ini boleh disembunyikan (Excel tetap lengkap 16 kolom)
  const kolomKeluar = KELUAR_RINCI.map((l, i) => ({ l, i })).filter(({ i }) => !sembunyiKosong || blok.some((b) => b.keluar[i]));
  const totJual = JUAL_RINCI.map((_, i) => blok.reduce((n, b) => n + b.jual[i], 0));
  const totKeluar = KELUAR_RINCI.map((_, i) => blok.reduce((n, b) => n + b.keluar[i], 0));
  const lebar = 3 + JUAL_RINCI.length + kolomKeluar.length + 5;
  return (
    <div className="max-h-[75vh] overflow-auto rounded-2xl border border-matur-200 bg-white shadow-sm">
      <table className="border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-20">
          <tr>
            <th rowSpan={2} className={`${th} sticky left-0 z-30 min-w-32`}>Tanggal</th>
            <th rowSpan={2} colSpan={2} className={`${th} min-w-72`}>Keterangan</th>
            <th colSpan={JUAL_RINCI.length} className={th}>Penjualan</th>
            <th colSpan={kolomKeluar.length} className={th}>Pengeluaran</th>
            <th colSpan={2} className={th}>Total</th>
            <th rowSpan={2} className={th}>Kas Seharusnya</th>
            <th rowSpan={2} className={th}>Setoran Aktual</th>
            <th rowSpan={2} className={th}>Selisih Kas</th>
          </tr>
          <tr>
            {JUAL_RINCI.map(([k, l]) => <th key={k} className={`${th} min-w-24`}>{l}</th>)}
            {kolomKeluar.map(({ l, i }) => <th key={i} className={`${th} min-w-24`}>{l}</th>)}
            <th className={`${th} min-w-24`}>Penjualan</th>
            <th className={`${th} min-w-24`}>Pengeluaran</th>
          </tr>
        </thead>
        <tbody>
          {blok.map((b) => {
            const n = 1 + b.baris.length;
            return [
              <tr key={b.tanggal} className="bg-amber-50/40 font-semibold">
                <td rowSpan={n} className="sticky left-0 z-10 border border-stone-300 bg-white px-2 py-1 align-top whitespace-nowrap">{tgl(b.tanggal)}</td>
                <td colSpan={2} className={td}>
                  {b.shift}
                  <button type="button" onClick={() => onPengeluaran(b.tanggal)} className="ml-2 rounded border border-matur-200 px-1.5 text-[10px] font-semibold text-matur-700 hover:bg-matur-50" title="Tambah pengeluaran tanggal ini">+ pengeluaran</button>
                </td>
                {b.jual.map((v, i) => <td key={i} className={`${td} text-right tabular-nums`}>{rp(v)}</td>)}
                {kolomKeluar.map(({ i }) => <td key={i} className={td} />)}
                <td className={`${td} text-right tabular-nums`}>{rp(b.totalJual)}</td>
                <td className={`${td} text-right tabular-nums`}>{rp(b.totalKeluar)}</td>
                {b.kas.map((v, i) => <td key={i} className={`${td} text-right tabular-nums ${i === 2 && v ? (v < 0 ? "text-red-600" : "text-emerald-700") : ""}`}>{v == null ? "" : rp(v) || "0"}</td>)}
              </tr>,
              ...b.baris.map((x, k) => (
                <tr key={`${b.tanggal}-${k}`} className={x.jenis === "subtotal" ? "font-bold" : ""}>
                  {x.jenis === "grup" ? (
                    <td colSpan={2} className={`${td} font-semibold italic`}>{x.teks}</td>
                  ) : x.jenis === "subtotal" ? (
                    <>
                      <td className={`${td} border-b border-b-stone-300`}>Rp</td>
                      <td className={`${td} border-b border-b-stone-300 text-right tabular-nums`}>{rp(x.nilai)}</td>
                    </>
                  ) : (
                    <>
                      <td className={td} />
                      <td className={td}>
                        {x.jenis === "item" ? (
                          <button type="button" onClick={() => onPengeluaran(b.tanggal, x.biaya as Biaya)} className="text-left hover:text-matur-700 hover:underline">{x.teks}</button>
                        ) : (
                          <span className="text-violet-700" title={x.ket}>{x.teks} <span className="text-[10px] text-violet-500">({x.ket})</span></span>
                        )}
                      </td>
                    </>
                  )}
                  {JUAL_RINCI.map((_, i) => <td key={i} className={`${td} ${x.jenis === "subtotal" ? "border-b border-b-stone-300" : ""}`} />)}
                  {kolomKeluar.map(({ i }) => (
                    <td key={i} className={`${td} text-right tabular-nums ${x.jenis === "subtotal" ? "border-b border-b-stone-300" : ""}`}>{x.jenis === "item" && x.kolom === i ? rp(x.nilai) : ""}</td>
                  ))}
                  {[0, 1, 2, 3, 4].map((i) => <td key={i} className={`${td} ${x.jenis === "subtotal" ? "border-b border-b-stone-300" : ""}`} />)}
                </tr>
              )),
            ];
          })}
          {!blok.length && (
            <tr><td colSpan={lebar} className="p-6 text-center text-stone-500">Belum ada data bulan ini.</td></tr>
          )}
        </tbody>
        <tfoot className="sticky bottom-0 z-20">
          <tr className="font-bold">
            <td className={`${th} sticky left-0 z-30`}>TOTAL</td>
            <td colSpan={2} className={th} />
            {totJual.map((v, i) => <td key={i} className={`${th} text-right tabular-nums`}>{rp(v)}</td>)}
            {kolomKeluar.map(({ i }) => <td key={i} className={`${th} text-right tabular-nums`}>{rp(totKeluar[i])}</td>)}
            <td className={`${th} text-right tabular-nums`}>{rp(blok.reduce((n, b) => n + b.totalJual, 0))}</td>
            <td className={`${th} text-right tabular-nums`}>{rp(blok.reduce((n, b) => n + b.totalKeluar, 0))}</td>
            {[0, 1, 2].map((i) => <td key={i} className={`${th} text-right tabular-nums`}>{rp(blok.reduce((n, b) => n + Number(b.kas[i] ?? 0), 0))}</td>)}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
