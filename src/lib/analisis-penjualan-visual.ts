import type { AnalisisPenjualan, FilterPenjualan } from "./analisis-penjualan";
/** Hari tanpa transaksi tetap nol; hanya hari dalam filter yang digambar. */
export function seriHarianPenjualan(
  data: Pick<AnalisisPenjualan, "harian">,
  filter: FilterPenjualan,
) {
  const sumber = new Map(data.harian.map((d) => [d.tanggal, d]));
  const rows: {
    tanggal: string;
    bersih: number;
    diskon: number;
    trx: number;
  }[] = [];
  const akhir = Date.parse(filter.sampai + "T00:00:00Z");
  for (
    let t = Date.parse(filter.dari + "T00:00:00Z");
    t <= akhir && rows.length < 400;
    t += 86400000
  ) {
    const d = new Date(t);
    if (!filter.hari.includes(d.getUTCDay() || 7)) continue;
    const tanggal = d.toISOString().slice(0, 10);
    const r = sumber.get(tanggal);
    rows.push({
      tanggal,
      bersih: Number(r?.bersih ?? 0),
      diskon: Number(r?.diskon ?? 0),
      trx: Number(r?.trx ?? 0),
    });
  }
  return rows;
}
export function komposisiPenjualan(data: AnalisisPenjualan) {
  const s = data.ringkasan;
  return [
    {
      nama: "Dengan promo",
      nilai: Number(s.promo_bersih),
      transaksi: s.promo_trx,
      warna: "#f59e0b",
    },
    {
      nama: "Tanpa promo",
      nilai: Number(s.bersih) - Number(s.promo_bersih),
      transaksi: s.trx - s.promo_trx,
      warna: "#2563eb",
    },
  ];
}
export const angkaVisual = (n: number) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(n);
export const rupiahRingkas = (n: number) =>
  Math.abs(n) >= 1000000
    ? `${angkaVisual(n / 1000000)} jt`
    : Math.abs(n) >= 1000
      ? `${angkaVisual(n / 1000)} rb`
      : angkaVisual(n);
export const tanggalVisual = (s: string) =>
  new Date(s + "T00:00:00Z").toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
