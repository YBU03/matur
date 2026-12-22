"use client";
import { useState, useTransition } from "react";
import { Kartu, isian } from "@/components/ui-halaman";
import { simpanModeHemat } from "@/lib/mode-hemat-actions";
import type { SetelanHemat } from "@/lib/mode-hemat";

const jam = Array.from({ length: 24 }, (_, i) => i);

export function ModeHematPanel({ awal }: { awal: SetelanHemat }) {
  const [s, setS] = useState(awal);
  const [pesan, setPesan] = useState<{ ok?: string; error?: string }>({});
  const [busy, start] = useTransition();
  return (
    <Kartu
      judul="💤 Mode Hemat"
      keterangan="Layar POS, antrean, dan dashboard berhenti memeriksa server saat tidak dipakai, lalu aktif lagi saat disentuh. Tidak mengunci login; tidak aktif selama keranjang POS berisi; transaksi offline tetap dikirim."
    >
      <div className="grid gap-3 sm:grid-cols-5">
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-5">
          <input type="checkbox" checked={s.aktif} onChange={(e) => setS({ ...s, aktif: e.target.checked })} className="size-4 accent-matur-500" />
          Aktifkan Mode Hemat
        </label>
        <label className="text-xs text-stone-500">
          Tidur setelah tidak dipakai (menit)
          <input type="number" min={2} max={120} value={s.menit} onChange={(e) => setS({ ...s, menit: Number(e.target.value) })} className={`${isian} mt-1 w-full`} />
        </label>
        <label className="text-xs text-stone-500">
          Keluar otomatis admin setelah tidur (menit, 0 = mati)
          <input type="number" min={0} max={240} value={s.keluar_menit} onChange={(e) => setS({ ...s, keluar_menit: Number(e.target.value) })} className={`${isian} mt-1 w-full`} />
        </label>
        <label className="text-xs text-stone-500">
          Jam tenang mulai (WIB)
          <select value={s.tenang_mulai} onChange={(e) => setS({ ...s, tenang_mulai: Number(e.target.value) })} className={`${isian} mt-1 w-full`}>
            {jam.map((j) => <option key={j} value={j}>{String(j).padStart(2, "0")}.00</option>)}
          </select>
        </label>
        <label className="text-xs text-stone-500">
          Jam tenang selesai (WIB)
          <select value={s.tenang_selesai} onChange={(e) => setS({ ...s, tenang_selesai: Number(e.target.value) })} className={`${isian} mt-1 w-full`}>
            {jam.map((j) => <option key={j} value={j}>{String(j).padStart(2, "0")}.00</option>)}
          </select>
        </label>
        <button
          disabled={busy}
          onClick={() =>
            start(async () => {
              setPesan({});
              const r = await simpanModeHemat(s);
              setPesan(r);
              try {
                sessionStorage.removeItem("matoer-mode-hemat");
              } catch {}
            })
          }
          className="self-end rounded-xl bg-matur-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          Simpan
        </button>
      </div>
      <p className="mt-2 text-xs text-stone-500">Pada jam tenang, layar tidur setelah 1 menit tidak disentuh. Keluar otomatis hanya untuk halaman admin/manajemen; POS, kasir, antrean, Pantau POS, dan Ruang Karyawan tidak pernah dikeluarkan. Perangkat lain memakai setelan baru paling lambat 30 menit.</p>
      {pesan.error && <p role="alert" className="mt-2 text-sm text-red-700">{pesan.error}</p>}
      {pesan.ok && <p role="status" className="mt-2 text-sm text-emerald-700">✓ {pesan.ok}</p>}
    </Kartu>
  );
}
