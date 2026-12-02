import { tglOperasional } from "./hari-operasional";
import type { FilterPenjualan } from "./analisis-penjualan";
export const geserTanggal = (s: string, n: number) =>
  new Date(Date.parse(s + "T00:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
export function mingguPembanding(today = tglOperasional()) {
  const hari = new Date(today + "T00:00:00Z").getUTCDay() || 7;
  const senin = geserTanggal(today, 1 - hari);
  return {
    a: { dari: geserTanggal(senin, -7), sampai: geserTanggal(senin, -1) },
    b: { dari: senin, sampai: geserTanggal(senin, 6) },
  };
}
export function benturanPeriode(
  a: Pick<FilterPenjualan, "dari" | "sampai">,
  b: Pick<FilterPenjualan, "dari" | "sampai">,
) {
  if (
    [a.dari, a.sampai, b.dari, b.sampai].some(
      (d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)),
    )
  )
    return "";
  return a.sampai >= b.dari
    ? `Periode sebelum (${a.dari} – ${a.sampai}) bertemu periode sesudah (${b.dari} – ${b.sampai}). Akhiri periode sebelum paling lambat ${geserTanggal(b.dari, -1)}.`
    : "";
}
export function periodeEfektif(p: FilterPenjualan, today = tglOperasional()) {
  return { ...p, sampai: p.sampai > today ? today : p.sampai };
}
export function samakanHariLengkap(
  a: Pick<FilterPenjualan, "dari" | "sampai">,
  b: Pick<FilterPenjualan, "dari" | "sampai">,
  today = tglOperasional(),
  hari = [1, 2, 3, 4, 5, 6, 7],
) {
  const lengkap = (p: typeof a) => {
    const akhir = p.sampai < today ? p.sampai : geserTanggal(today, -1);
    const rows: string[] = [];
    for (
      let d = p.dari, n = 0;
      d <= akhir && n < 400;
      d = geserTanggal(d, 1), n++
    ) {
      if (hari.includes(new Date(d + "T00:00:00Z").getUTCDay() || 7))
        rows.push(d);
    }
    return rows;
  };
  const aa = lengkap(a),
    bb = lengkap(b),
    n = Math.min(aa.length, bb.length);
  if (!n)
    throw new Error(
      "Belum ada hari operasional lengkap yang cocok dengan filter pada kedua periode.",
    );
  return { a: { ...a, sampai: aa[n - 1] }, b: { ...b, sampai: bb[n - 1] } };
}
export function akhirEfektif(p: {
  filter: FilterPenjualan;
  data: { periode?: { efektif_sampai: string | null } };
}) {
  return p.data.periode
    ? (p.data.periode.efektif_sampai ?? geserTanggal(p.filter.dari, -1))
    : p.filter.sampai;
}
export function durasiCampaign(mulai: string, selesai: string) {
  const n =
    Math.round((Date.parse(selesai) - Date.parse(mulai)) / 86400000) + 1;
  if (!Number.isFinite(n) || n < 1 || n > 400)
    throw new Error(
      "Durasi campaign harus 1–400 hari. Gunakan tanggal kustom untuk rentang lain.",
    );
  return {
    a: { dari: geserTanggal(mulai, -n), sampai: geserTanggal(mulai, -1) },
    b: { dari: mulai, sampai: selesai },
  };
}
