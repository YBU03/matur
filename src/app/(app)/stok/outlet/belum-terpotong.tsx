"use client";

// Penjualan yang belum memotong stok bahan karena resep menunya baru diisi setelah terjual.
// Tampilkan menu & bahan yang seharusnya terpakai; Owner/Admin Pusat/Finance bisa "Potong susulan" (pratinjau dulu).
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { tanya } from "@/components/dialog-tanya";
import { potongSusulanStok, stokBelumTerpotong, type BelumTerpotong } from "@/lib/stok-outlet-actions";

const ang = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const rp = (n: number) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");

export function BelumTerpotongPanel({ outlet, bolehPotong }: { outlet: string | null; bolehPotong: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<BelumTerpotong | null>(null);
  const [pesan, setPesan] = useState<{ ok?: string; error?: string } | null>(null);
  const [buka, setBuka] = useState(false);
  const [muat, setMuat] = useState(0);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!outlet) return;
    let batal = false;
    stokBelumTerpotong(outlet).then((r) => !batal && (r.error ? setPesan({ error: r.error }) : setData(r.data ?? null)));
    return () => {
      batal = true;
    };
  }, [outlet, muat]);

  if (!outlet || !data) return pesan?.error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{pesan.error}</p> : null;
  if (!data.transaksi)
    return (
      <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
        ✅ <b>Semua penjualan sudah memotong stok bahan</b> ({data.dari} s/d {data.sampai}).
        {pesan?.ok && <span className="ml-1 text-emerald-800">{pesan.ok}</span>}
      </p>
    );
  const nilai = data.bahan.reduce((n, b) => n + Number(b.nilai), 0);
  const potong = async () => {
    const daftar = data.bahan.slice(0, 8).map((b) => `• ${b.nama}: −${ang(b.jumlah)} ${b.satuan}`).join("\n");
    const ya = await tanya(
      `Potong stok susulan untuk ${data.transaksi} transaksi (${data.dari} s/d ${data.sampai})?\n${daftar}${data.bahan.length > 8 ? `\n… dan ${data.bahan.length - 8} bahan lain` : ""}\n\nNilai HPP ±${rp(nilai)}. Memakai resep saat ini, jam transaksi asli tidak diubah, dan tidak bisa terpotong dua kali. Bila sudah SO setelah transaksi ini, SO berikutnya akan menyesuaikan lagi.`,
      { judul: "Potong susulan stok", ya: "Potong sekarang" },
    );
    if (!ya) return;
    start(async () => {
      const r = await potongSusulanStok(outlet, data.dari, data.sampai);
      setPesan(r);
      if (r.ok) {
        setMuat((n) => n + 1);
        router.refresh();
      }
    });
  };
  return (
    <section className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm">
      <button type="button" onClick={() => setBuka(!buka)} className="flex w-full items-center justify-between gap-2 text-left" aria-expanded={buka}>
        <span>
          <b>⚠️ {data.transaksi} penjualan belum memotong stok bahan</b> — resep menunya diisi setelah terjual. Bahan seharusnya terpakai ±{rp(nilai)}.
        </span>
        <span className="shrink-0 text-xs font-semibold text-red-800">{buka ? "Tutup ▲" : "Rincian ▼"}</span>
      </button>
      {pesan?.error && <p role="alert" className="mt-2 rounded-lg bg-white p-2 text-red-800">{pesan.error}</p>}
      {buka && (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="overflow-auto rounded-lg border bg-white">
            <table className="min-w-full text-xs">
              <thead className="bg-stone-50"><tr><th className="px-2 py-1.5 text-left">Menu</th><th className="px-2 py-1.5 text-right">Qty</th><th className="px-2 py-1.5 text-right">Transaksi</th></tr></thead>
              <tbody>{data.menu.map((m) => <tr key={m.nama} className="border-t"><td className="px-2 py-1">{m.nama}</td><td className="px-2 py-1 text-right tabular-nums">{ang(m.qty)}</td><td className="px-2 py-1 text-right tabular-nums">{m.transaksi}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="overflow-auto rounded-lg border bg-white">
            <table className="min-w-full text-xs">
              <thead className="bg-stone-50"><tr><th className="px-2 py-1.5 text-left">Bahan</th><th className="px-2 py-1.5 text-right">Terpakai (resep)</th><th className="px-2 py-1.5 text-right">HPP</th></tr></thead>
              <tbody>{data.bahan.map((b) => <tr key={b.bahan_id} className="border-t"><td className="px-2 py-1">{b.urutan && b.urutan < 90 ? `${b.urutan}. ` : ""}{b.nama}</td><td className="px-2 py-1 text-right tabular-nums">{ang(b.jumlah)} {b.satuan}</td><td className="px-2 py-1 text-right tabular-nums">{rp(b.nilai)}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="lg:col-span-2">
            {bolehPotong ? (
              <button type="button" disabled={pending} onClick={potong} className="rounded-lg bg-red-700 px-4 py-2 font-bold text-white disabled:opacity-50">
                {pending ? "Memotong…" : "✂️ Potong susulan stok"}
              </button>
            ) : (
              <p className="text-xs text-stone-600">Pemotongan susulan dilakukan oleh Owner/Admin Pusat/Finance.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
