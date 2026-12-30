// Susunan "Rinci (format akunting)" Catatan Harian — sama untuk layar & Excel, mengikuti file inputan harian Ruma:
// baris tanggal (Full Shift / n Shift + penjualan per kanal), lalu tiap pengeluaran satu baris (nominal di kolom
// kategorinya, judul grup bila >1 item), produk marketing/influencer per penerima, dan subtotal pengeluaran "Rp …".
import { KELUAR, kolomKategori } from "./ruma-excel";
import { nilaiHari, type KanalHarian, type Manual, type PosHari } from "./harian";

export const JUAL_RINCI: [KanalHarian, string][] = [
  ["tunai", "Tunai"],
  ["non_tunai", "Non Tunai"],
  ["gofood", "Go Food"],
  ["grabfood", "Grab Food"],
  ["tiktok", "Tiktok Go"],
  ["ruma_app", "Ruma App"],
  ["shopeefood", "Shopee Food"],
  ["diskon", "Discount"],
];
export const KELUAR_RINCI = KELUAR.map(([l]) => (l === "Biaya Lain-lain" ? "Lain Lain" : l));

export type BiayaRinci = { id: string; tanggal: string; kategori_id: string; jumlah: number; keterangan: string | null; sumber: string };
export type ProdukRinci = { id: string; tanggal: string; jenis: string; penerima: string | null; items: { nama: string; qty: number }[]; total_hpp: number };
export type HariRinci = PosHari & { shift?: number; seharusnya?: number | null; setoran?: number | null; selisih?: number | null };

export type BarisRinci =
  | { jenis: "grup"; teks: string }
  | { jenis: "item"; teks: string; kolom: number; nilai: number; biaya: BiayaRinci }
  | { jenis: "marketing"; teks: string; ket: string }
  | { jenis: "subtotal"; nilai: number };
export type BlokRinci = {
  tanggal: string;
  shift: string;
  jual: number[];
  totalJual: number;
  totalKeluar: number;
  keluar: number[];
  kas: [number | null, number | null, number | null];
  baris: BarisRinci[];
};

export function susunRinci(hari: HariRinci[], manual: Manual[], biaya: BiayaRinci[], kategori: { id: string; nama: string }[], produk: ProdukRinci[] = []) {
  const namaKat = new Map(kategori.map((k) => [k.id, k.nama]));
  const tanggal = [...new Set([...hari.map((h) => h.tanggal), ...manual.map((m) => m.tanggal), ...biaya.map((b) => b.tanggal), ...produk.map((p) => p.tanggal)])].sort();
  const blok: BlokRinci[] = [];
  for (const t of tanggal) {
    const h = hari.find((x) => x.tanggal === t);
    const v = nilaiHari((h ?? { tanggal: t }) as PosHari, manual);
    const jual = JUAL_RINCI.map(([k]) => v[k].akhir);
    jual[1] += v.tumbler.akhir; // tumbler tidak punya kolom di format Ruma → masuk Non Tunai
    const items = biaya.filter((b) => b.tanggal === t);
    const prod = produk.filter((p) => p.tanggal === t);
    if (!jual.some(Boolean) && !items.length && !prod.length && h?.setoran == null && h?.selisih == null) continue;
    const baris: BarisRinci[] = [];
    const keluar = KELUAR_RINCI.map(() => 0);
    const perKat = new Map<string, BiayaRinci[]>();
    for (const b of items) perKat.set(b.kategori_id, [...(perKat.get(b.kategori_id) ?? []), b]);
    for (const [kid, list] of perKat) {
      const nama = namaKat.get(kid) ?? "Lain-lain";
      const kol = kolomKategori(nama);
      if (list.length > 1) baris.push({ jenis: "grup", teks: nama });
      for (const b of list) {
        baris.push({ jenis: "item", teks: `${b.keterangan?.trim() || nama}${b.sumber === "pusat" ? " (pusat)" : ""}`, kolom: kol, nilai: Number(b.jumlah), biaya: b });
        keluar[kol] += Number(b.jumlah);
      }
    }
    // produk marketing/influencer: bukan uang keluar (biayanya lewat HPP stok), ditulis per penerima sebagai keterangan
    for (const p of prod)
      baris.push({
        jenis: "marketing",
        teks: `${p.jenis.replace(/_/g, " ")}${p.penerima ? ` ${p.penerima}` : ""}`,
        ket: `${p.items.map((i) => `${i.qty}x ${i.nama}`).join(", ")} · HPP Rp ${Math.round(Number(p.total_hpp)).toLocaleString("id-ID")}`,
      });
    const totalKeluar = keluar.reduce((a, b) => a + b, 0);
    if (items.length) baris.push({ jenis: "subtotal", nilai: totalKeluar });
    blok.push({
      tanggal: t,
      shift: h?.shift && h.shift > 1 ? `${h.shift} Shift` : "Full Shift",
      jual,
      totalJual: jual.slice(0, 7).reduce((a, b) => a + b, 0) - jual[7],
      totalKeluar,
      keluar,
      kas: [h?.seharusnya ?? null, h?.setoran ?? null, h?.selisih ?? null],
      baris,
    });
  }
  return blok;
}
