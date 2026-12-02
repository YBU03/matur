import type { PaketAnalisis } from "./analisis-penjualan-export";
import { hariPenjualan } from "./analisis-penjualan";
export function outletAnalisis(p: PaketAnalisis) {
  if (p.filter.outlet)
    return (
      p.data.outlet.find((o) => o.id === p.filter.outlet)?.nama ??
      "Outlet terpilih (nama belum tersedia)"
    );
  const names = p.data.outlet.map((o) => o.nama);
  return names.length === 1
    ? names[0]
    : names.length
      ? `Gabungan outlet: ${names.join(", ")}`
      : "Tidak ada outlet sesuai akses";
}
export function tanggalAnalisis(s: string) {
  return new Date(s + "T00:00:00Z").toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
export function rentangAnalisis(p: PaketAnalisis) {
  return `${tanggalAnalisis(p.filter.dari)} – ${tanggalAnalisis(p.filter.sampai)}`;
}
export function konteksAnalisis(p: PaketAnalisis) {
  const f = p.filter,
    ids = f.campaign_ids ?? [];
  return [
    ["Outlet", outletAnalisis(p)],
    ["Periode diminta", rentangAnalisis(p)],
    [
      "Data tersedia",
      p.data.periode?.efektif_sampai === null
        ? "Belum dimulai"
        : `${tanggalAnalisis(f.dari)} – ${tanggalAnalisis(p.data.periode?.efektif_sampai ?? f.sampai)}${p.data.periode?.belum_selesai ? " · belum selesai; hari berjalan dapat parsial" : ""}`,
    ],
    [
      "Hari dihitung",
      `${p.data.hari} hari · ${f.hari.map((n) => hariPenjualan[n - 1]).join(", ")}`,
    ],
    [
      "Jam",
      f.semua_jam
        ? "Semua jam (WIB)"
        : `${f.jam_mulai} sampai sebelum ${f.jam_selesai} WIB`,
    ],
    ["Kanal", f.kanal || "Semua kanal"],
    [
      "Cakupan",
      f.hanya_campaign
        ? "Hanya transaksi campaign pilihan"
        : f.promo
          ? "Hanya transaksi promo terpilih"
          : "Seluruh penjualan",
    ],
    [
      "Campaign rincian",
      ids.length
        ? ids
            .map(
              (id) => p.data.promo_pilihan.find((c) => c.id === id)?.nama ?? id,
            )
            .join(", ")
        : "Semua campaign",
    ],
  ];
}
export function kolomPeriode(p: PaketAnalisis) {
  return `${p.label}\n${rentangAnalisis(p)}`;
}
