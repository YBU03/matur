// Satuan takaran fleksibel untuk resep: pengguna boleh mengetik dalam gram, kg, ml, liter, sdm, pcs, pack, dll.
// Takaran tetap DISIMPAN dalam satuan pakai bahan (yang dipakai POS untuk potong stok & HPP).

export type BahanSatuan = { satuan_pakai: string; satuan_beli?: string | null; konversi?: number | string | null };
export type OpsiSatuan = { satuan: string; label: string; faktor: number };

const MASSA: Record<string, number> = { mg: 0.001, g: 1, gr: 1, gram: 1, ons: 100, kg: 1000 };
const VOLUME: Record<string, number> = { ml: 1, cc: 1, sdt: 5, sdm: 15, oz: 29.5735, cup: 240, l: 1000, liter: 1000 };
const HITUNG: Record<string, number> = { pcs: 1, buah: 1, biji: 1, butir: 1, lembar: 1, porsi: 1, lusin: 12, kodi: 20 };
const URUT_MASSA = ["mg", "g", "ons", "kg"];
const URUT_VOLUME = ["ml", "sdt", "sdm", "oz", "cup", "liter"];
const URUT_HITUNG = ["pcs", "buah", "lusin"];
const NAMA: Record<string, string> = { g: "gram", gr: "gram", sdt: "sdt (5 ml)", sdm: "sdm (15 ml)", oz: "oz (29,6 ml)", cup: "cup (240 ml)", ons: "ons (100 g)", lusin: "lusin (12)", l: "liter" };

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const angka = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 3 });

function keluarga(s: string): [Record<string, number>, string[]] | null {
  const k = norm(s);
  if (k in MASSA) return [MASSA, URUT_MASSA];
  if (k in VOLUME) return [VOLUME, URUT_VOLUME];
  if (k in HITUNG) return [HITUNG, URUT_HITUNG];
  return null;
}

/** Daftar satuan yang bisa dipilih untuk satu bahan. faktor = berapa satuan pakai dalam 1 satuan pilihan. */
export function opsiSatuan(b: BahanSatuan): OpsiSatuan[] {
  const dasar = b.satuan_pakai || "pcs";
  const hasil: OpsiSatuan[] = [{ satuan: dasar, label: `${NAMA[norm(dasar)] ?? dasar} (satuan stok)`, faktor: 1 }];
  const kel = keluarga(dasar);
  if (kel) {
    const [tabel, urut] = kel;
    const f0 = tabel[norm(dasar)];
    for (const s of urut) {
      if (s === norm(dasar) || (tabel[s] === f0 && NAMA[s] && NAMA[s] === NAMA[norm(dasar)])) continue;
      if (hasil.some((o) => norm(o.satuan) === s)) continue;
      hasil.push({ satuan: s, label: NAMA[s] ?? s, faktor: tabel[s] / f0 });
    }
  }
  const beli = (b.satuan_beli ?? "").trim();
  const konv = Number(b.konversi);
  if (beli && konv > 0 && !hasil.some((o) => norm(o.satuan) === norm(beli))) {
    hasil.push({ satuan: beli, label: `${beli} (isi ${angka(konv)} ${dasar})`, faktor: konv });
  }
  return hasil;
}

export function faktorSatuan(b: BahanSatuan, satuan: string | null | undefined): number {
  if (!satuan) return 1;
  return opsiSatuan(b).find((o) => norm(o.satuan) === norm(satuan))?.faktor ?? 1;
}

/** Nilai yang diketik dalam satuan pilihan → takaran satuan pakai (dibulatkan 3 desimal seperti di database). */
export const keDasar = (nilai: number, faktor: number) => Math.round(nilai * faktor * 1000) / 1000;

/** Takaran satuan pakai → angka untuk ditampilkan dalam satuan pilihan (tanpa nol berlebih). */
export function dariDasar(takaran: number, faktor: number) {
  const v = takaran / (faktor || 1);
  return String(Number(v.toFixed(6))).replace(".", ",");
}

/** Ubah teks isian Indonesia (koma desimal) menjadi angka. Kosong/tidak valid → NaN. */
export function bacaAngka(teks: string) {
  const t = teks.trim().replace(/\s/g, "");
  if (!t) return NaN;
  return Number(t.replace(",", "."));
}

/** Peringatan ramah untuk takaran yang mungkin salah ketik. null = wajar. */
export function cekTakaran(takaranDasar: number, b: BahanSatuan): string | null {
  if (!(takaranDasar > 0)) return null;
  const k = norm(b.satuan_pakai);
  if (k in MASSA || k in VOLUME) {
    const g = takaranDasar * (MASSA[k] ?? VOLUME[k] ?? 1);
    if (g < 0.05) return "Sangat kecil — mungkin salah satuan (mis. menulis pack padahal maksudnya gram).";
    if (g < 0.5) return "Di bawah 0,5 — wajar untuk sejumput (garam) atau bagian dari adonan batch; pastikan sesuai SOP.";
    if (g > 2000) return "Lebih dari 2 kg/liter per porsi — periksa kembali.";
    return null;
  }
  if (takaranDasar < 0.1) return `Pecahan sangat kecil dari 1 ${b.satuan_pakai} — lebih jelas bila satuan pakai bahan diubah ke satuan terkecil (mis. buah/gram).`;
  if (takaranDasar > 100) return "Lebih dari 100 per porsi — periksa kembali.";
  return null;
}

