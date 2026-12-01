import type { AturanPromo, PemakaianPromo } from "./promo";
export type ItemPerforma = {
  menu_id: string;
  nama: string;
  varian_ids: string[];
  qty: number;
  harga: number | null;
};
export type TransaksiPerforma = PemakaianPromo & {
  promo_id: string;
  outlet_id: string;
  kanal: string;
  subtotal_snapshot: number;
  aturan: AturanPromo[];
  rincian: Record<string, number>;
  items: ItemPerforma[];
};
export type KuotaPerforma = {
  promo_id: string;
  promo: string;
  tanggal: string;
  outlet_id: string | null;
  outlet: string;
  menu_id: string;
  menu: string | null;
  kuota: number;
  terpakai: number;
  cakupan: string;
  versi: number;
  bersama: boolean;
  habis_at: string | null;
};
export type DataPerforma = {
  transaksi: TransaksiPerforma[];
  kuota: KuotaPerforma[];
};
export type MenuPerforma = {
  id: string;
  nama: string;
  qty: number;
  normal: number;
  diskon: number;
  bersih: number;
};
/** Integer largest-remainder allocation: never charges anything, and always reconciles to the actual transaction discount. */
export function alokasiDiskon(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum),
    result = exact.map(Math.floor);
  let rest = total - result.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, f: v - result[i] }))
    .sort((a, b) => b.f - a.f || a.i - b.i);
  for (const x of order) {
    if (rest-- <= 0) break;
    result[x.i]++;
  }
  return result;
}
export function rincianMenu(t: TransaksiPerforma): MenuPerforma[] | null {
  if (
    !t.items?.length ||
    t.items.some((i) => i.harga === null || !Number.isFinite(Number(i.harga)))
  )
    return null;
  if (
    t.items.reduce((s, i) => s + i.qty * Number(i.harga), 0) !==
      Number(t.subtotal_snapshot) ||
    Number(t.subtotal) !== Number(t.subtotal_snapshot)
  )
    return null;
  const remaining = { ...t.rincian };
  const rows = t.items.map((i) => {
    const rule = (t.aturan ?? []).find(
      (a) =>
        a.menu_id === i.menu_id &&
        (a.varian_ids ?? []).every((v) => i.varian_ids.includes(v)),
    );
    const h = Number(i.harga);
    const unit = !rule
      ? 0
      : rule.jenis === "persen"
        ? Math.floor((h * rule.nilai) / 100)
        : rule.jenis === "potongan"
          ? Math.min(h, rule.nilai)
          : rule.jenis === "gratis"
            ? h
            : Math.max(h - rule.nilai, 0);
    const qty =
      t.cakupan === "transaksi"
        ? i.qty
        : unit > 0
          ? Math.min(i.qty, Number(remaining[i.menu_id] ?? 0))
          : 0;
    if (t.cakupan !== "transaksi")
      remaining[i.menu_id] = Math.max(
        0,
        Number(remaining[i.menu_id] ?? 0) - qty,
      );
    return {
      id: i.menu_id,
      nama: i.nama,
      qty,
      normal: qty * h,
      weight: t.cakupan === "transaksi" ? qty * h : qty * unit,
    };
  });
  if (
    t.cakupan !== "transaksi" &&
    Object.values(remaining).some((v) => Number(v) > 0)
  )
    return null;
  const parts = alokasiDiskon(
    Number(t.diskon),
    rows.map((i) => i.weight),
  );
  if (parts.reduce((a, b) => a + b, 0) !== Number(t.diskon)) return null;
  return rows
    .map((i, n) => ({
      id: i.id,
      nama: i.nama,
      qty: i.qty,
      normal: i.normal,
      diskon: parts[n],
      bersih: i.normal - parts[n],
    }))
    .filter((i) => i.qty > 0);
}
export function ringkasPerforma(transaksi: TransaksiPerforma[]) {
  const aktif = transaksi.filter((t) => t.status === "lunas");
  const menus = new Map<string, MenuPerforma>();
  const days = new Map<
    string,
    { tanggal: string; transaksi: number; diskon: number; bayar: number }
  >();
  let belumRinci = 0;
  for (const t of aktif) {
    const day = days.get(t.tanggal) ?? {
      tanggal: t.tanggal,
      transaksi: 0,
      diskon: 0,
      bayar: 0,
    };
    day.transaksi++;
    day.diskon += Number(t.diskon);
    day.bayar += Number(t.total);
    days.set(t.tanggal, day);
    const items = rincianMenu(t);
    if (!items) {
      belumRinci++;
      continue;
    }
    for (const i of items) {
      const key = i.id + "|" + i.nama;
      const old = menus.get(key) ?? {
        ...i,
        qty: 0,
        normal: 0,
        diskon: 0,
        bersih: 0,
      };
      old.qty += i.qty;
      old.normal += i.normal;
      old.diskon += i.diskon;
      old.bersih += i.bersih;
      menus.set(key, old);
    }
  }
  return {
    aktif,
    menus: [...menus.values()].sort(
      (a, b) => b.qty - a.qty || a.nama.localeCompare(b.nama),
    ),
    harian: [...days.values()].sort((a, b) =>
      a.tanggal.localeCompare(b.tanggal),
    ),
    belumRinci,
    diskon: aktif.reduce((s, t) => s + Number(t.diskon), 0),
    normal: aktif.reduce((s, t) => s + Number(t.subtotal), 0),
    bayar: aktif.reduce((s, t) => s + Number(t.total), 0),
    unit: aktif.reduce((s, t) => s + Number(t.qty), 0),
  };
}
export const CATATAN_PERFORMA =
  "Hanya transaksi lunas. Diskon promo sudah tercatat pada penjualan, bukan biaya tambahan. Total bayar mencakup seluruh keranjang dan dapat memuat diskon lain. Rincian menu memakai harga/aturan saat transaksi; diskon yang dibatasi atau voucher dialokasikan proporsional dengan pembulatan rupiah, bukan potongan tambahan. Voucher mencakup seluruh menu keranjang, unit kuotanya transaksi. Target kuota mengikuti pengaturan saat ini, bukan bukti target historis; kuota bersama menghitung seluruh outlet. Reservasi belum dibayar tidak dihitung.";
