import { hitung, type Laporan } from "./laporan";
import { potonganBulan, type RentangKomparasi } from "./komparasi-periode";
export function rencanaSumber(r: RentangKomparasi, laporan: Laporan[]) {
  return potonganBulan(r).map((bagian) => {
    const cocok = laporan.filter(
      (l) => l.periode.slice(0, 7) === bagian.dari.slice(0, 7),
    );
    if (cocok.length > 1)
      throw new Error(
        "Ada lebih dari satu laporan resmi untuk bulan yang sama. Periksa laporan sebelum membandingkan.",
      );
    if (cocok.length && !bagian.penuh)
      throw new Error(
        "Rentang ini memotong bulan yang mempunyai laporan resmi. Pilih bulan penuh untuk memakai angka laporan; ringkasan bulanan tidak dibagi rata menjadi data harian.",
      );
    return { ...bagian, laporan: cocok[0] ?? null };
  });
}
export const angkaResmi = (l: Laporan) => {
  const h = hitung(l);
  return {
    omzet: h.totalPenjualan,
    hpp: h.hpp,
    diskon: Number(l.diskon),
    laba: h.labaBersih,
  };
};
