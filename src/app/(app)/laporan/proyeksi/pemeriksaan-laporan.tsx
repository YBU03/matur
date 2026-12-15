"use client";
// Panel pemeriksaan laporan: daftar periksa sebelum terbit, temuan berbahasa sehari-hari + tombol "Perbaiki di sini",
// rumus ala Excel lengkap dengan angka, dan perbandingan per kolom dengan Catatan Harian. Hanya tampilan.
import { useState } from "react";
import Link from "@/components/memuat";
import { formatRupiah } from "@/lib/format";
import { BARIS_PENDAPATAN, type Baris, type Laporan } from "@/lib/laporan";
import { bedaSinkron, rumusLaporan, type CatatanBulan, type periksaLaporan } from "@/lib/laporan-periksa";

/** Gulir ke kotak isian lalu sorot sebentar (seperti melompat ke sel di Excel). */
export function sorotIsian(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  const input = el instanceof HTMLInputElement ? el : el.querySelector("input");
  window.setTimeout(() => input?.focus({ preventScroll: true }), 350);
  el.classList.add("ring-4", "ring-red-300");
  window.setTimeout(() => el.classList.remove("ring-4", "ring-red-300"), 2500);
}

export function PemeriksaanLaporan({
  l,
  hasil,
  catatan,
  rumusLama,
  terbit,
  manual,
  outletId,
  bulan,
  onAmbilUlang,
}: {
  l: Laporan;
  hasil: ReturnType<typeof periksaLaporan>;
  catatan: CatatanBulan | null;
  rumusLama: { pendapatan: Record<string, number>; diskon: number } | null;
  terbit: { pendapatan: Baris[]; diskon: number } | null;
  manual: boolean;
  outletId: string;
  bulan: string;
  onAmbilUlang: () => void;
}) {
  const [rinci, setRinci] = useState(false);
  const error = hasil.temuan.filter((t) => t.tingkat === "error");
  const ingat = hasil.temuan.filter((t) => t.tingkat === "peringatan");
  const bedaTerbit = terbit && catatan ? bedaSinkron(terbit, catatan) : [];
  const hrefHarian = `/catatan-harian?outlet=${outletId}&bulan=${bulan}`;
  const nilaiLap = (nama: string) => Number(l.pendapatan.find((x) => x.nama === nama)?.jumlah ?? 0);

  return (
    <section aria-label="Pemeriksaan laporan" className={`space-y-3 rounded-2xl border-2 p-4 ${error.length ? "border-red-300 bg-red-50/40" : "border-green-300 bg-green-50/40"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-bold">{error.length ? "❌ Laporan belum bisa diterbitkan" : "✅ Pemeriksaan laporan"}</h2>
        {catatan && (
          <Link href={hrefHarian} className="rounded-lg border border-matur-300 bg-white px-3 py-1.5 text-xs font-semibold text-matur-700">
            Buka Catatan Harian →
          </Link>
        )}
      </div>

      {/* daftar periksa sebelum terbit */}
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {hasil.daftar.map((d) => (
          <li key={d.label} className="flex items-center gap-2">
            <span aria-hidden>{d.ok ? "✅" : d.info ? "⚠️" : "❌"}</span>
            <span className={d.ok ? "" : d.info ? "text-amber-800" : "font-semibold text-red-700"}>{d.label}</span>
            {!d.ok && d.info && <span className="text-xs text-amber-700">({d.info})</span>}
          </li>
        ))}
      </ul>

      {[...error, ...ingat].map((t) => (
        <div key={t.kode} role={t.tingkat === "error" ? "alert" : undefined} className={`rounded-xl border p-3 text-sm ${t.tingkat === "error" ? "border-red-200 bg-white" : "border-amber-200 bg-amber-50"}`}>
          <p className={`font-bold ${t.tingkat === "error" ? "text-red-700" : "text-amber-900"}`}>{t.tingkat === "error" ? "⛔" : "⚠️"} {t.judul}</p>
          <p className="mt-1 text-stone-700">{t.sebab}</p>
          <p className="mt-1 text-stone-700">👉 {t.saran}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {t.sasaran && (
              <button type="button" onClick={() => sorotIsian(t.sasaran!)} className="rounded-lg bg-matur-700 px-3 py-1.5 text-xs font-semibold text-white">
                Perbaiki di sini
              </button>
            )}
            {t.kode === "sinkron" && !manual && (
              <button type="button" onClick={onAmbilUlang} className="rounded-lg border border-matur-400 bg-white px-3 py-1.5 text-xs font-semibold text-matur-700">
                Ambil ulang dari Catatan Harian
              </button>
            )}
            {(t.kode === "sinkron" || t.kode === "kas") && (
              <Link href={hrefHarian} className="rounded-lg border border-matur-300 bg-white px-3 py-1.5 text-xs font-semibold text-matur-700">
                Buka Catatan Harian
              </Link>
            )}
          </div>
        </div>
      ))}

      {bedaTerbit.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          ⚠️ Versi yang sudah terbit ke Mitra berbeda dengan Catatan Harian saat ini ({bedaTerbit.map((b) => `${b.nama}: terbit ${formatRupiah(b.laporan)}, Catatan Harian ${formatRupiah(b.catatan)}`).join(" · ")}). Versi terbit tidak berubah otomatis; terbitkan versi baru bila Catatan Harian yang benar.
        </p>
      )}

      {/* rumus ala Excel dengan angka */}
      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
        <table className="w-full text-xs">
          <tbody>
            {rumusLaporan(l).map((r) => (
              <tr key={r.label} className={`border-b last:border-0 ${r.buruk ? "bg-red-50" : ""}`}>
                <th className="whitespace-nowrap px-2 py-1.5 text-left font-semibold">{r.label}</th>
                <td className="px-2 py-1.5 text-stone-500">= {r.rumus}</td>
                <td className="whitespace-nowrap px-2 py-1.5 font-mono tabular-nums">= {r.angka}</td>
                <td className={`whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums ${r.buruk ? "text-red-700" : ""}`}>
                  {r.buruk ? "🔴 " : ""}
                  {formatRupiah(r.hasil)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {catatan && (
        <div>
          <button type="button" onClick={() => setRinci(!rinci)} className="text-sm font-semibold text-matur-700 underline">
            {rinci ? "Tutup" : "Lihat"} perbandingan per kolom dengan Catatan Harian
          </button>
          {rinci && (
            <div className="mt-2 overflow-x-auto rounded-xl border border-stone-200 bg-white">
              <table className="w-full text-xs">
                <thead className="bg-stone-50 text-left text-stone-500">
                  <tr>
                    <th className="px-2 py-1.5">Kolom</th>
                    <th className="px-2 py-1.5 text-right">Laporan ini</th>
                    <th className="px-2 py-1.5 text-right">Catatan Harian</th>
                    {rumusLama && <th className="px-2 py-1.5 text-right" title="Rumus proyeksi lama (per kanal, sebelum diskon). Hanya pembanding, tidak dipakai di laporan.">Rumus lama (pembanding)</th>}
                  </tr>
                </thead>
                <tbody>
                  {[...BARIS_PENDAPATAN, ["diskon", "Discount"] as [string, string]].map(([k, nama]) => {
                    const lap = k === "diskon" ? Number(l.diskon) : nilaiLap(nama);
                    const cat = k === "diskon" ? catatan.diskon : Number(catatan.pendapatan[k] ?? 0);
                    const beda = Math.abs(lap - cat) > 1;
                    return (
                      <tr key={k} className={`border-t ${beda ? "bg-red-50" : ""}`}>
                        <td className="px-2 py-1">{nama}</td>
                        <td className={`px-2 py-1 text-right tabular-nums ${beda ? "font-bold text-red-700" : ""}`}>{formatRupiah(lap)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{formatRupiah(cat)}</td>
                        {rumusLama && <td className="px-2 py-1 text-right tabular-nums text-stone-400">{formatRupiah(k === "diskon" ? rumusLama.diskon : Number(rumusLama.pendapatan[k] ?? 0))}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {catatan.diskonInfo > 0 && (
                <p className="border-t px-2 py-1.5 text-xs text-stone-500">
                  Diskon/promo POS {formatRupiah(catatan.diskonInfo)} sudah dipotong langsung di kolom tunai/non tunai (sama dengan Catatan Harian), jadi tidak dikurangkan lagi.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
