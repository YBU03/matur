import { cekReimburse } from "./laporan-reimburse";
import { hitung, type Laporan } from "./laporan";
export type PemeriksaanPreview = { teks: string; serius?: boolean };
/** Read-only diagnosis. Never adjusts source figures or infers payment status. */
export function periksaPratinjau(l: Laporan): PemeriksaanPreview[] {
  const hasil: PemeriksaanPreview[] = [];
  const reimburseError = cekReimburse(l.reimburse ?? [], l.periode, l.beban, l.transfer);
  if (reimburseError) hasil.push({ teks: reimburseError, serius: true });
  if (
    !l.outlet_id ||
    !l.nama_outlet?.trim() ||
    !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(l.periode)
  )
    hasil.push({ teks: "Outlet atau periode belum lengkap.", serius: true });
  const angka = [
    l.modal_awal,
    l.persediaan_awal,
    l.pembelian,
    l.persediaan_akhir,
    l.diskon,
    l.sedekah,
    l.persen_sedekah,
    l.tagihan_titipan ?? 0,
    l.laba_bersih ?? 0,
    ...l.pendapatan.map((x) => x.jumlah),
    ...l.beban.map((x) => x.jumlah),
    ...l.bagi_hasil.flatMap((x) => [x.jumlah, x.persen]),
    ...l.transfer.map((x) => x.jumlah),
  ];
  if (angka.some((n) => !Number.isFinite(Number(n)))) {
    hasil.push({
      teks: "Ada nilai angka yang tidak valid. Perbaiki di editor sebelum membuat dokumen.",
      serius: true,
    });
    return hasil;
  }
  if (!l.pj_laporan?.trim())
    hasil.push({ teks: "Penanggung jawab laporan belum diisi." });
  if (!l.mitra?.trim()) hasil.push({ teks: "Nama mitra belum diisi." });
  if (!l.penandatangan?.trim())
    hasil.push({ teks: "Nama penandatangan belum diisi." });
  if (!l.karyawan.length)
    hasil.push({
      teks: "Daftar karyawan masih kosong; periksa bila outlet sudah beroperasi.",
    });
  if (
    [l.persediaan_awal, l.pembelian, l.persediaan_akhir].some(
      (n) => Number(n) < 0,
    )
  )
    hasil.push({
      teks: "Ada nilai persediaan atau pembelian negatif. Periksa sumbernya.",
    });
  const h = hitung(l);
  if (
    ![h.totalPenjualan, h.hpp, h.labaKotor, h.labaBersih].every(Number.isFinite)
  )
    hasil.push({
      teks: "Total perhitungan tidak valid. Periksa nominal yang diinput.",
      serius: true,
    });
  if (h.hpp < 0)
    hasil.push({
      teks: "HPP bernilai negatif. Periksa persediaan awal, pembelian, titipan dan persediaan akhir.",
    });
  if (!l.bagi_hasil.length)
    hasil.push({ teks: "Rincian pembagian hasil belum tersedia." });
  else if (
    Math.abs(l.bagi_hasil.reduce((n, x) => n + Number(x.persen), 0) - 100) >
    0.01
  )
    hasil.push({
      teks: "Total persentase pembagian hasil bukan 100%. Periksa skema atau sumber laporan.",
    });
  return hasil;
}

/** JSONB may return keys in a different order; equal fields must not look unsaved. */
export function sidikIsianPratinjau(value: unknown): string {
  function urut(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(urut);
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, urut(x)]),
      );
    return v;
  }
  return JSON.stringify(urut(value));
}
