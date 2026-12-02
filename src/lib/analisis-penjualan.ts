export type CampaignPilihan = {
  id: string;
  nama: string;
  mulai?: string;
  selesai?: string;
  hari?: number[];
  slot?: { mulai: string; selesai: string }[];
  kanal_ids?: string[];
  outlet_ids?: string[];
  kuota?: number | null;
  per_menu?: boolean;
  bersama?: boolean;
  aktif?: boolean;
};
export type FilterPenjualan = {
  outlet: string;
  dari: string;
  sampai: string;
  hari: number[];
  semua_jam: boolean;
  jam_mulai: string;
  jam_selesai: string;
  kanal: string;
  promo: string;
  campaign_ids?: string[];
  hanya_campaign?: boolean;
};
export type BarisPenjualan = {
  id: string;
  waktu: string;
  tanggal: string;
  nomor: number;
  outlet: string;
  kanal: string;
  item: string | null;
  qty: number | null;
  tanpa_jam: boolean;
  kotor: number;
  diskon: number;
  bersih: number;
  promo: string | null;
  diskon_promo: number;
  cakupan: string | null;
};
export type AnalisisPenjualan = {
  promo_pilihan: CampaignPilihan[];
  periode?: {
    diminta_sampai: string;
    efektif_sampai: string | null;
    hari_ini: string;
    belum_selesai: boolean;
  };
  campaign?: {
    id: string;
    nama: string;
    trx: number;
    kotor: number;
    bersih: number;
    diskon: number;
    qty: number;
  }[];
  campaign_menu?: {
    campaign: string;
    nama: string;
    menu: string;
    qty: number;
  }[];
  outlet: { id: string; nama: string }[];
  sidik: string;
  jumlah: number;
  tanpa_jam: number;
  hari: number;
  ringkasan: {
    trx: number;
    kotor: number;
    diskon: number;
    bersih: number;
    promo_trx: number;
    promo_bersih: number;
    promo_diskon: number;
    qty: number;
    tanpa_qty: number;
  };
  harian: { tanggal: string; trx: number; bersih: number; diskon: number }[];
  baris: BarisPenjualan[];
};
export const PERAN_ANALISIS = [
  "owner",
  "admin_pusat",
  "finance",
  "hrd",
  "marketing",
];
export const hariPenjualan = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];
export function validasiFilter(p: FilterPenjualan) {
  if (
    p.campaign_ids &&
    (!Array.isArray(p.campaign_ids) ||
      p.campaign_ids.length > 100 ||
      p.campaign_ids.some((id) => typeof id !== "string"))
  )
    throw new Error("Pilih maksimal 100 campaign.");
  const valid = (s: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !isNaN(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  if (
    !valid(p.dari) ||
    !valid(p.sampai) ||
    p.sampai < p.dari ||
    (Date.parse(p.sampai) - Date.parse(p.dari)) / 86400000 > 399
  )
    throw new Error("Pilih tanggal awal–akhir yang valid, maksimal 400 hari.");
  if (
    !p.hari.length ||
    p.hari.some((n) => !Number.isInteger(n) || n < 1 || n > 7)
  )
    throw new Error("Pilih minimal satu hari.");
  if (
    !p.semua_jam &&
    (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.jam_mulai) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.jam_selesai) ||
      p.jam_mulai === p.jam_selesai)
  )
    throw new Error("Jam awal–akhir harus valid dan berbeda.");
}
export function metrikPenjualan(d: AnalisisPenjualan) {
  const s = d.ringkasan;
  return {
    Transaksi: s.trx,
    "Item / cup": s.qty,
    "Penjualan kotor": s.kotor,
    "Total diskon": s.diskon,
    "Penjualan bersih": s.bersih,
    "Rata-rata per struk": s.trx ? s.bersih / s.trx : 0,
    "Hari terpilih": d.hari,
    "Transaksi / hari": d.hari ? s.trx / d.hari : 0,
    "Penjualan / hari": d.hari ? s.bersih / d.hari : 0,
    "Transaksi promo": s.promo_trx,
    "Transaksi nonpromo": s.trx - s.promo_trx,
    "Penjualan promo": s.promo_bersih,
    "Penjualan nonpromo": s.bersih - s.promo_bersih,
    "Diskon promo / voucher": s.promo_diskon,
  };
}
export function selisihPenjualan(a: number, b: number) {
  return { nominal: b - a, persen: a === 0 ? null : ((b - a) / a) * 100 };
}
