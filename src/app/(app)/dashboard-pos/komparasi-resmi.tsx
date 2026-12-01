import Link from "next/link";
const rupiahLaporan = (n: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 2,
  }).format(n);
export type AngkaKomparasi = {
  omzet: number;
  hpp: number;
  diskon: number;
  laba: number | null;
  sumber: { label: string; id?: string }[];
};
export function KomparasiResmi({
  a,
  b,
  judulA,
  judulB,
  hariA,
  hariB,
}: {
  a: AngkaKomparasi;
  b: AngkaKomparasi;
  judulA: string;
  judulB: string;
  hariA: number;
  hariB: number;
}) {
  const rows: [string, number | null, number | null][] = [
    ["Omzet bersih setelah diskon", a.omzet, b.omzet],
    ["Rata-rata omzet per hari", a.omzet / hariA, b.omzet / hariB],
    ["Diskon", a.diskon, b.diskon],
    ["HPP*", a.hpp, b.hpp],
    ["Laba bersih resmi", a.laba, b.laba],
  ];
  const max = Math.max(a.omzet, b.omzet, 1);
  return (
    <section className="space-y-4 rounded-2xl border border-matur-100 bg-white p-4 sm:p-6">
      <h3 className="text-lg font-bold">Perbandingan ringkasan keuangan</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {[a, b].map((s, i) => (
          <div key={i} className="min-w-0 rounded-xl bg-matur-50 p-4">
            <h4 className="font-bold">
              {i === 0 ? "A" : "B"} · {i === 0 ? judulA : judulB}
            </h4>
            <p className="text-xs text-stone-500">
              {i === 0 ? hariA : hariB} hari
            </p>
            <p className="my-2 text-xl font-bold">{rupiahLaporan(s.omzet)}</p>
            <div
              className="h-3 rounded-full bg-stone-200"
              role="img"
              aria-label={`Omzet ${rupiahLaporan(s.omzet)}`}
            >
              <div
                className={`h-3 rounded-full ${i === 0 ? "bg-orange-500" : "bg-blue-500"}`}
                style={{ width: `${(Math.max(0, s.omzet) / max) * 100}%` }}
              />
            </div>
            <ul className="mt-3 space-y-1 text-xs">
              {s.sumber.map((x, j) => (
                <li key={j}>
                  {x.id ? (
                    <Link className="underline" href={`/laporan/${x.id}`}>
                      {x.label} ↗
                    </Link>
                  ) : (
                    x.label
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-sm">
          <caption className="mb-3 text-left text-xs text-stone-500">
            Selisih = A − B; perubahan (%) memakai B sebagai dasar. Angka sumber
            dipertahankan; rata-rata dan selisih ditampilkan maksimal 2 desimal.
          </caption>
          <thead className="bg-matur-50">
            <tr>
              {["Metrik", "A", "B", "Selisih A − B", "Perubahan"].map((h) => (
                <th key={h} className="p-3 text-left">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, x, y]) => (
              <tr key={label} className="border-b border-stone-100">
                <th className="p-3 text-left font-medium">{label}</th>
                <td className="p-3 tabular-nums">
                  {x === null ? "Tidak tersedia" : rupiahLaporan(x)}
                </td>
                <td className="p-3 tabular-nums">
                  {y === null ? "Tidak tersedia" : rupiahLaporan(y)}
                </td>
                <td className="p-3 tabular-nums">
                  {x === null || y === null ? "—" : rupiahLaporan(x - y)}
                </td>
                <td className="p-3">
                  {x === null || y === null || y === 0
                    ? "—"
                    : `${(((x - y) / Math.abs(y)) * 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-stone-600">
        Laporan resmi menggantikan ringkasan POS untuk bulan yang sama, sehingga
        omzet tidak dihitung dua kali. Rincian struk, cup, menu, jam ramai dan
        tren harian tidak tersedia dari ringkasan bulanan; angka tersebut tidak
        dianggap nol.
      </p>
      <p className="text-xs text-stone-500">
        *HPP laporan memakai persediaan dan pembelian; HPP POS mengikuti data
        transaksi/resep. Laba bersih hanya dibandingkan bila kedua periode
        seluruhnya mempunyai laporan resmi. Perhatikan jumlah hari dan sumber
        saat membandingkan bulan berjalan dengan bulan penuh.
      </p>
    </section>
  );
}
