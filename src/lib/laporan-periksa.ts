// Pemeriksaan laporan keuangan sebelum terbit: sinkron dengan Catatan Harian + angka wajar (HPP, laba kotor, persediaan).
// Murni (tanpa akses DB) supaya dipakai sama persis di layar Proyeksi dan di server saat "Setujui Terbit".
// Hanya MEMERIKSA; tidak mengubah angka laporan apa pun.
import { BARIS_PENDAPATAN, hitung, type Laporan } from "./laporan";
import { KANAL_HARIAN, totalBulan, type Manual, type PosHari } from "./harian";

/** Total sebulan Catatan Harian (sudah termasuk koreksi/angka platform). */
export type CatatanBulan = {
  pendapatan: Record<string, number>;
  diskon: number;
  /** diskon/promo yang sudah dipotong langsung di kolom tunai/QRIS (info, sejak 5 Nov) */
  diskonInfo: number;
  /** jumlah hari dengan selisih kas ≠ 0 */
  hariSelisihKas: number;
};

export type Temuan = {
  kode: string;
  tingkat: "error" | "peringatan";
  judul: string;
  sebab: string;
  saran: string;
  /** id kotak isian yang perlu diperbaiki (untuk tombol "Perbaiki di sini") */
  sasaran?: string;
};

export type BarisRumus = { label: string; rumus: string; angka: string; hasil: number; buruk: boolean; sasaran?: string };

const rp = (n: number) => `${n < 0 ? "−" : ""}${Math.round(Math.abs(n)).toLocaleString("id-ID")}`;
const TOLERANSI = 1;

/** Ringkas rekap_harian + input manual menjadi total sebulan per kolom. */
export function ringkasCatatanHarian(hari: (PosHari & { selisih?: number | null; diskon_info?: number | null })[], manual: Manual[]): CatatanBulan {
  const t = totalBulan(hari, manual);
  const pendapatan: Record<string, number> = {};
  for (const k of KANAL_HARIAN) pendapatan[k] = Math.round(t[k] * 100) / 100;
  return {
    pendapatan,
    diskon: Math.round(t.diskon * 100) / 100,
    diskonInfo: hari.reduce((s, h) => s + Number(h.diskon_info ?? 0), 0),
    hariSelisihKas: hari.filter((h) => h.selisih != null && Math.abs(Number(h.selisih)) > TOLERANSI).length,
  };
}

/** Kolom pendapatan yang berbeda antara laporan dan Catatan Harian (Pendapatan Lain-Lain tidak dibandingkan: itu isian tambahan). */
export function bedaSinkron(l: Pick<Laporan, "pendapatan" | "diskon">, c: CatatanBulan) {
  const out: { kunci: string; nama: string; laporan: number; catatan: number }[] = [];
  for (const [k, nama] of BARIS_PENDAPATAN) {
    const lap = Number(l.pendapatan.find((x) => x.nama === nama)?.jumlah ?? 0);
    const cat = Number(c.pendapatan[k] ?? 0);
    if (Math.abs(lap - cat) > TOLERANSI) out.push({ kunci: k, nama, laporan: lap, catatan: cat });
  }
  if (Math.abs(Number(l.diskon) - c.diskon) > TOLERANSI) out.push({ kunci: "diskon", nama: "Discount", laporan: Number(l.diskon), catatan: c.diskon });
  return out;
}

/** Rumus laporan ditampilkan seperti di Excel lengkap dengan angkanya; baris bermasalah ditandai. */
export function rumusLaporan(l: Laporan): BarisRumus[] {
  const h = hitung(l);
  const titip = Number(l.tagihan_titipan ?? 0);
  const awal = Number(l.persediaan_awal);
  return [
    {
      label: "Total penjualan",
      rumus: "Σ pendapatan − Discount",
      angka: `${rp(h.totalPenjualan + Number(l.diskon))} − ${rp(Number(l.diskon))}`,
      hasil: h.totalPenjualan,
      buruk: h.totalPenjualan < 0,
    },
    {
      label: "HPP",
      rumus: `Persediaan awal + Pembelian${titip ? " + Titipan" : ""} − Persediaan akhir`,
      angka: `${rp(awal)}${awal <= 0 && h.totalPenjualan > 0 ? " 🔴" : ""} + ${rp(Number(l.pembelian))}${titip ? ` + ${rp(titip)}` : ""} − ${rp(Number(l.persediaan_akhir))}`,
      hasil: h.hpp,
      buruk: h.hpp < 0,
      sasaran: awal <= 0 ? "isi-awal" : "isi-akhir",
    },
    {
      label: "Laba kotor",
      rumus: "Total penjualan − HPP",
      angka: `${rp(h.totalPenjualan)} − (${rp(h.hpp)})`,
      hasil: h.labaKotor,
      buruk: h.labaKotor > h.totalPenjualan + TOLERANSI,
    },
    {
      label: "Laba bersih",
      rumus: "Laba kotor − Sedekah − Total beban",
      angka: `${rp(h.labaKotor)} − ${rp(Number(l.sedekah))} − ${rp(l.beban.reduce((s, b) => s + Number(b.jumlah || 0), 0))}`,
      hasil: h.labaBersih,
      buruk: false,
    },
  ];
}

/**
 * Periksa laporan. `error` = memblokir terbit; `peringatan` = perlu dilihat tetapi boleh terbit.
 * - wajibSinkron: sumber otomatis → beda dengan Catatan Harian memblokir; impor/manual → hanya peringatan.
 */
export function periksaLaporan(
  l: Laporan,
  o: { catatan?: CatatanBulan | null; wajibSinkron?: boolean; adaLaporanSebelum?: boolean } = {},
): { temuan: Temuan[]; daftar: { label: string; ok: boolean; info?: string }[]; bisaTerbit: boolean } {
  const h = hitung(l);
  const temuan: Temuan[] = [];
  const jual = h.totalPenjualan;
  const awal = Number(l.persediaan_awal);
  const beli = Number(l.pembelian) + Number(l.tagihan_titipan ?? 0);
  const akhir = Number(l.persediaan_akhir);

  const beda = o.catatan ? bedaSinkron(l, o.catatan) : [];
  if (beda.length)
    temuan.push({
      kode: "sinkron",
      tingkat: o.wajibSinkron ? "error" : "peringatan",
      judul: "Pendapatan belum sama dengan Catatan Harian",
      sebab: beda.map((b) => `${b.nama}: laporan ${rp(b.laporan)}, Catatan Harian ${rp(b.catatan)}`).join(" · "),
      saran: o.wajibSinkron
        ? "Klik \"Ambil ulang dari Catatan Harian\". Bila angkanya memang perlu dibetulkan, betulkan di Catatan Harian (koreksi tercatat dengan alasan), bukan di laporan."
        : "Laporan ini dari impor/manual. Pastikan selisihnya memang disengaja (mis. koreksi dari Excel) atau samakan lewat Catatan Harian.",
      sasaran: "isi-pendapatan",
    });

  const awalKosong = awal <= 0 && jual > 0;
  if (awalKosong)
    temuan.push({
      kode: "awal",
      tingkat: "error",
      judul: "Persediaan awal masih Rp0",
      sebab: o.adaLaporanSebelum
        ? "Persediaan akhir laporan bulan lalu tercatat Rp0."
        : "Ini bulan pertama outlet di sistem, jadi persediaan awal belum terisi otomatis.",
      saran: "Isi dengan nilai stok di awal bulan (persediaan akhir bulan lalu / hasil SO awal bulan). Tanpa ini HPP jadi minus dan laba kotor terlihat lebih besar dari penjualan.",
      sasaran: "isi-awal",
    });

  if (h.hpp < -TOLERANSI || h.labaKotor > jual + TOLERANSI) {
    const sebab = awalKosong
      ? "Penyebab paling mungkin: persediaan awal masih Rp0."
      : beli <= 0
        ? "Penyebab paling mungkin: pembelian bulan ini Rp0 (kiriman gudang / belanja / tagihan titipan belum masuk)."
        : `Penyebab paling mungkin: persediaan akhir (${rp(akhir)}) lebih besar dari stok yang tersedia (${rp(awal + beli)}).`;
    temuan.push({
      kode: "hpp",
      tingkat: "error",
      judul: "Laba kotor lebih besar dari penjualan (HPP minus) — tidak mungkin",
      sebab: `HPP = ${rp(awal)} + ${rp(beli)} − ${rp(akhir)} = ${rp(h.hpp)}. ${sebab}`,
      saran: awalKosong
        ? "Isi persediaan awal yang benar."
        : beli <= 0
          ? "Periksa pembelian: kiriman gudang yang sudah diterima, belanja bahan, dan tagihan snack/dessert titipan."
          : "Periksa persediaan akhir (hasil SO) dan pembelian bulan ini.",
      sasaran: awalKosong ? "isi-awal" : beli <= 0 ? "isi-pembelian" : "isi-akhir",
    });
  }

  if (jual > 0 && beli <= 0 && !awalKosong)
    temuan.push({
      kode: "pembelian",
      tingkat: "peringatan",
      judul: "Pembelian bahan Rp0",
      sebab: "Tidak ada kiriman gudang, belanja bahan, atau tagihan titipan bulan ini.",
      saran: "Pastikan memang tidak ada pembelian, atau isi angkanya.",
      sasaran: "isi-pembelian",
    });

  if (jual > 0 && h.hpp >= 0) {
    const r = h.hpp / jual;
    if (r > 0.85)
      temuan.push({ kode: "hpp-besar", tingkat: "peringatan", judul: `HPP sangat besar (${Math.round(r * 100)}% dari penjualan)`, sebab: "Biasanya HPP kedai kopi 25–60% penjualan.", saran: "Periksa persediaan akhir (mungkin terlalu kecil) dan pembelian (mungkin tercatat dua kali).", sasaran: "isi-akhir" });
    else if (r < 0.05 && !awalKosong)
      temuan.push({ kode: "hpp-kecil", tingkat: "peringatan", judul: `HPP sangat kecil (${Math.round(r * 100)}% dari penjualan)`, sebab: "Biasanya HPP kedai kopi 25–60% penjualan.", saran: "Periksa persediaan akhir (mungkin terlalu besar) dan pembelian (mungkin belum lengkap).", sasaran: "isi-akhir" });
  }

  if (jual > 0)
    for (const b of l.beban)
      if (!/gaji/i.test(b.nama) && Number(b.jumlah) > jual * 0.3)
        temuan.push({
          kode: `beban:${b.nama}`,
          tingkat: "peringatan",
          judul: `${b.nama} ${rp(Number(b.jumlah))} (${Math.round((Number(b.jumlah) / jual) * 100)}% dari penjualan)`,
          sebab: "Satu jenis beban lebih dari 30% penjualan.",
          saran: "Pastikan biaya ini memang dibebankan ke outlet ini dan ke bulan ini (bukan biaya pusat atau dobel input).",
          sasaran: "isi-beban",
        });

  if (o.catatan?.hariSelisihKas)
    temuan.push({
      kode: "kas",
      tingkat: "peringatan",
      judul: `Ada selisih kas di ${o.catatan.hariSelisihKas} hari`,
      sebab: "Setoran aktual tidak sama dengan kas seharusnya.",
      saran: "Telusuri di Catatan Harian (kolom Selisih). Laporan tetap boleh terbit; pastikan selisihnya sudah dijelaskan.",
    });

  const daftar = [
    ...(o.catatan ? [{ label: "Sinkron dengan Catatan Harian", ok: !beda.length, info: beda.length && !o.wajibSinkron ? "peringatan (impor/manual)" : undefined }] : []),
    { label: "Persediaan awal terisi", ok: !awalKosong },
    { label: "HPP wajar (tidak minus)", ok: h.hpp >= -TOLERANSI },
    { label: "Laba kotor ≤ penjualan", ok: h.labaKotor <= jual + TOLERANSI },
    ...(o.catatan ? [{ label: "Kas tanpa selisih", ok: !o.catatan.hariSelisihKas, info: o.catatan.hariSelisihKas ? "peringatan" : undefined }] : []),
  ];
  return { temuan, daftar, bisaTerbit: !temuan.some((t) => t.tingkat === "error") };
}
