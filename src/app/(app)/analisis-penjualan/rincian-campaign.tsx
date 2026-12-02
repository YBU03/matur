"use client";
import { rincianCampaign } from "@/lib/analisis-campaign";
import type { PaketAnalisis } from "@/lib/analisis-penjualan-export";
import { formatRupiah } from "@/lib/format";
export function RincianCampaign({ paket: p }: { paket: PaketAnalisis }) {
  const rows = rincianCampaign(p.data, p.filter),
    menu = p.data.campaign_menu ?? [];
  const total = rows.reduce(
    (a, r) => ({
      trx: a.trx + Number(r.trx),
      diskon: a.diskon + Number(r.diskon),
      bersih: a.bersih + Number(r.bersih),
    }),
    { trx: 0, diskon: 0, bersih: 0 },
  );
  return (
    <section className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4">
      <h3 className="font-bold">Kontribusi campaign pilihan · {p.label}</h3>
      <p className="my-2 text-sm">
        Gabungan: {total.trx} transaksi · Diskon promo{" "}
        {formatRupiah(total.diskon)} · Total bayar {formatRupiah(total.bersih)}
      </p>
      <p className="mb-3 text-xs text-stone-500">
        Satu transaksi dihitung sekali. Total bayar dan item mencakup seluruh
        keranjang transaksi campaign, bukan hanya menu yang didiskon. Campaign
        lain tidak masuk ringkasan pilihan ini.
      </p>
      <div className="overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              {[
                "Campaign",
                "Transaksi",
                "Item keranjang",
                "Kotor",
                "Diskon promo",
                "Total bayar",
              ].map((k) => (
                <th key={k} className="p-2 text-left">
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-2">{r.nama}</td>
                <td>{r.trx}</td>
                <td>{r.qty}</td>
                <td>{formatRupiah(r.kotor)}</td>
                <td>{formatRupiah(r.diskon)}</td>
                <td>{formatRupiah(r.bersih)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <p className="py-3 text-sm text-stone-500">
          Belum ada pemakaian campaign pilihan pada periode ini.
        </p>
      )}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm text-amber-800">
          Lihat menu dalam transaksi campaign
        </summary>
        <p className="my-2 text-xs text-stone-500">
          Rincian berdasarkan item transaksi yang tersimpan; impor tanpa rincian
          menu tidak dipecah atau ditebak.
        </p>
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left">Campaign</th>
                <th className="text-left">Menu</th>
                <th className="text-left">Jumlah item</th>
              </tr>
            </thead>
            <tbody>
              {menu.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="p-2">{r.nama}</td>
                  <td>{r.menu}</td>
                  <td>{r.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
