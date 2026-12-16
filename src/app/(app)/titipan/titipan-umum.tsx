"use client";

import { useState } from "react";
import { isian } from "@/components/ui-halaman";

// Bagian bersama tampilan titipan per barang (rekap, riwayat, tabel per tanggal).
export type RiwayatBarang = { id: string; menu_id: string | null; barang_id: string | null; tanggal: string; qty: number; jenis?: string; catatan: string | null; nama_pembuat: string | null; created_at: string };
export type Jenis = "masuk" | "retur" | "rusak" | "koreksi";

export const JENIS: { v: Jenis; label: string; nada: "hijau" | "kuning" | "merah" | "biru" }[] = [
  { v: "masuk", label: "Barang masuk", nada: "hijau" },
  { v: "retur", label: "Retur ke produsen", nada: "kuning" },
  { v: "rusak", label: "Rusak / tidak layak jual", nada: "merah" },
  { v: "koreksi", label: "Koreksi (+/−)", nada: "biru" },
];
export const angka = (n: number) => (Number(n ?? 0) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
export const hariIni = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
export const tglPendek = (t: string) => new Date(t + "T00:00:00").toLocaleDateString("id-ID", { weekday: "short", day: "2-digit", month: "short" });
export const bertanda = (j: Jenis, q: string) => (j === "retur" || j === "rusak" ? -Math.abs(Number(q)) : Number(q));


export function EditCatatan({ data, satuan, pending, tutup, simpan }: { data: RiwayatBarang; satuan: string; pending: boolean; tutup: () => void; simpan: (v: { qty: string; tanggal: string; jenis: Jenis; catatan: string }) => void }) {
  const [v, setV] = useState({ qty: String(Math.abs(data.qty)), tanggal: data.tanggal, jenis: (data.jenis ?? "masuk") as Jenis, catatan: data.catatan ?? "" });
  const [minus, setMinus] = useState(data.qty < 0 && (data.jenis ?? "masuk") === "koreksi");
  return (
    <div role="dialog" aria-modal className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => e.target === e.currentTarget && tutup()}>
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl">
        <h3 className="text-lg font-bold text-kopi-900">✏️ Edit catatan titipan</h3>
        <div className="grid grid-cols-2 gap-2">
          <select value={v.jenis} onChange={(e) => setV({ ...v, jenis: e.target.value as Jenis })} className={`${isian} col-span-2`}>
            {JENIS.map((j) => <option key={j.v} value={j.v}>{j.label}</option>)}
          </select>
          <label className="text-xs text-stone-500">Jumlah ({satuan})<input value={v.qty} onChange={(e) => setV({ ...v, qty: e.target.value.replace(/[^\d]/g, "") })} inputMode="numeric" className={`${isian} mt-1 w-full`} /></label>
          <label className="text-xs text-stone-500">Tanggal<input type="date" max={hariIni()} value={v.tanggal} onChange={(e) => setV({ ...v, tanggal: e.target.value })} className={`${isian} mt-1 w-full`} /></label>
          {v.jenis === "koreksi" && <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={minus} onChange={(e) => setMinus(e.target.checked)} /> Koreksi mengurangi stok (−)</label>}
          <input value={v.catatan} onChange={(e) => setV({ ...v, catatan: e.target.value })} placeholder="catatan" className={`${isian} col-span-2`} />
        </div>
        <div className="flex gap-2">
          <button onClick={tutup} className="flex-1 rounded-xl border border-stone-200 py-2.5 text-sm font-semibold">Batal</button>
          <button disabled={pending || !Number(v.qty)} onClick={() => simpan({ ...v, qty: v.jenis === "koreksi" && minus ? `-${v.qty}` : v.qty })} className="flex-1 rounded-xl bg-matur-500 py-2.5 text-sm font-bold text-white disabled:opacity-50">Simpan</button>
        </div>
      </div>
    </div>
  );
}

