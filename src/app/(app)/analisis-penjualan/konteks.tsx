import type { PaketAnalisis } from "@/lib/analisis-penjualan-export";
import { konteksAnalisis } from "@/lib/analisis-konteks";
export function KonteksAnalisis({ paket }: { paket: PaketAnalisis[] }) {
  return (
    <div
      className={`my-4 grid min-w-0 gap-3 ${paket.length === 2 ? "md:grid-cols-2" : ""}`}
    >
      {paket.map((p, i) => (
        <div
          key={i}
          className="min-w-0 rounded-xl border border-amber-100 bg-amber-50/50 p-4"
        >
          <h3 className="mb-3 text-sm font-bold">
            {paket.length === 2 ? `${i ? "B" : "A"} · ` : ""}
            {p.label}
          </h3>
          <dl className="space-y-2 text-xs">
            {konteksAnalisis(p).map(([k, v]) => (
              <div
                key={k}
                className="grid grid-cols-[100px_minmax(0,1fr)] gap-2"
              >
                <dt className="text-stone-500">{k}</dt>
                <dd className="break-words font-medium text-stone-700">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
