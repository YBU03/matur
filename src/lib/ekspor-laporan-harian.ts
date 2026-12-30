// Ekspor Excel Catatan Harian dua sheet: Sheet 1 "Catatan Harian" (TOTAL = rumus SUM) dan
// Sheet 2 "Ringkasan Laporan" yang RUMUSNYA merujuk ke TOTAL Sheet 1 — seperti buku Excel tim akunting.
// Nilai hasil rumus ikut disimpan (cached) agar langsung terbaca walau Excel belum menghitung ulang.
import type { Worksheet } from "exceljs";
import { BARIS_PENDAPATAN } from "./laporan";

export type IsianLaporanHarian = {
  persediaan_awal: number;
  pembelian: number;
  tagihan_titipan: number;
  persediaan_akhir: number;
  persen_sedekah: number;
  /** beban di laporan (draft) — dipakai untuk "beban di luar Catatan Harian" (gaji, sewa, dll.) */
  beban: { nama: string; jumlah: number }[];
};

export type KolomEkspor = { key: string; label: string; jenis: string };

/** Huruf kolom Excel dari nomor (1 = A). */
export const hurufKolom = (n: number) => {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

/**
 * Isi Sheet 1: judul (baris 1), kepala (baris 2), data (baris 3..), TOTAL = SUM.
 * Mengembalikan peta key kolom → alamat sel TOTAL beserta nilainya.
 */
export function isiLembarHarian(ws: Worksheet, judul: string, kolom: KolomEkspor[], baris: { tanggal: string; nilai: (number | string | null)[] }[]) {
  ws.addRow([judul]).font = { bold: true, size: 13 };
  ws.addRow(["Tanggal", ...kolom.map((k) => k.label)]).font = { bold: true };
  for (const b of baris) ws.addRow([b.tanggal, ...b.nilai.map((v) => v ?? null)]);
  const awal = 3;
  const akhir = 2 + baris.length;
  const barisTotal = akhir + 1;
  const tot: Record<string, { alamat: string; nilai: number }> = {};
  const isiTotal: (string | number | { formula: string; result: number } | null)[] = ["TOTAL"];
  kolom.forEach((k, i) => {
    if (k.jenis === "keterangan") return isiTotal.push(null);
    const h = hurufKolom(i + 2);
    const nilai = baris.reduce((s, b) => s + Number(b.nilai[i] ?? 0), 0);
    tot[k.key] = { alamat: `'${ws.name}'!$${h}$${barisTotal}`, nilai };
    isiTotal.push(baris.length ? { formula: `SUM(${h}${awal}:${h}${akhir})`, result: nilai } : 0);
  });
  ws.addRow(isiTotal).font = { bold: true };
  ws.columns.forEach((c, i) => {
    c.width = i === 0 ? 12 : 16;
    if (i > 0 && kolom[i - 1]?.jenis !== "keterangan") c.numFmt = "#,##0";
    if (i > 0 && kolom[i - 1]?.jenis === "keterangan") c.width = 48;
  });
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 2 }];
  return tot;
}

/**
 * Isi Sheet 2 "Ringkasan Laporan": pendapatan & pengeluaran = rumus ke TOTAL Sheet 1; persediaan/pembelian/sedekah
 * = sel isian kuning (terisi dari draft laporan bila ada). Ada baris CEK otomatis (HPP minus / laba kotor > penjualan).
 */
export function isiLembarLaporan(
  ws: Worksheet,
  o: {
    judul: string;
    total: Record<string, { alamat: string; nilai: number }>;
    /** nilai kanal yang kolomnya disembunyikan di Sheet 1 (tetap ikut dihitung) */
    kanalTersembunyi: Record<string, number>;
    biaya: { key: string; label: string }[];
    isian: IsianLaporanHarian | null;
  },
) {
  ws.columns = [{ width: 52 }, { width: 20 }, { width: 60 }];
  ws.addRow([o.judul]).font = { bold: true, size: 13 };
  ws.addRow(["Angka putih = otomatis dari sheet Catatan Harian (rumus). Sel kuning = isian (boleh diubah)."]).font = { italic: true, color: { argb: "FF78716C" } };
  const isianFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFEF3C7" } };
  let n = ws.rowCount;
  const nilai: Record<string, number> = {};
  const tambah = (label: string, isi: { formula: string; result: number } | number, opsi: { isian?: boolean; tebal?: boolean; ket?: string; kunci?: string } = {}) => {
    const r = ws.addRow([label, isi, opsi.ket ?? null]);
    n = r.number;
    r.getCell(2).numFmt = "#,##0";
    if (opsi.isian) r.getCell(2).fill = isianFill;
    if (opsi.tebal) r.font = { bold: true };
    if (opsi.kunci) nilai[opsi.kunci] = typeof isi === "number" ? isi : isi.result;
    return n;
  };
  const kepala = (t: string) => (ws.addRow([t]).font = { bold: true, color: { argb: "FF7C2D12" } });

  kepala("PENDAPATAN");
  const barisPend: number[] = [];
  let jmlPend = 0;
  for (const [k, nama] of BARIS_PENDAPATAN) {
    const t = o.total[k];
    const v = t ? t.nilai : Number(o.kanalTersembunyi[k] ?? 0);
    jmlPend += v;
    barisPend.push(
      t ? tambah(nama, { formula: t.alamat, result: v }) : tambah(nama, v, { ket: "kolom disembunyikan di sheet 1 (nilai saat ekspor)" }),
    );
  }
  const tDiskon = o.total.diskon;
  const rDiskon = tDiskon ? tambah("Discount", { formula: tDiskon.alamat, result: tDiskon.nilai }) : tambah("Discount", Number(o.kanalTersembunyi.diskon ?? 0));
  const diskon = tDiskon ? tDiskon.nilai : Number(o.kanalTersembunyi.diskon ?? 0);
  const rJual = tambah("Total penjualan", { formula: `SUM(B${barisPend[0]}:B${barisPend[barisPend.length - 1]})-B${rDiskon}`, result: jmlPend - diskon }, { tebal: true, kunci: "jual" });

  kepala("HARGA POKOK PENJUALAN");
  const i = o.isian;
  const rAwal = tambah("Persediaan awal", i?.persediaan_awal ?? 0, { isian: true, ket: "WAJIB diisi (persediaan akhir bulan lalu / SO awal bulan)" });
  const rBeli = tambah("Pembelian bahan baku", i?.pembelian ?? 0, { isian: true });
  const rTitip = tambah("Tagihan titipan produsen (yang terjual)", i?.tagihan_titipan ?? 0, { isian: true });
  const rAkhir = tambah("Persediaan akhir (hasil SO)", i?.persediaan_akhir ?? 0, { isian: true });
  const hpp = (i?.persediaan_awal ?? 0) + (i?.pembelian ?? 0) + (i?.tagihan_titipan ?? 0) - (i?.persediaan_akhir ?? 0);
  const rHpp = tambah("Harga pokok penjualan (HPP)", { formula: `B${rAwal}+B${rBeli}+B${rTitip}-B${rAkhir}`, result: hpp }, { tebal: true });
  const lk = nilai.jual - hpp;
  const rLk = tambah("LABA KOTOR", { formula: `B${rJual}-B${rHpp}`, result: lk }, { tebal: true });

  kepala("BEBAN OPERASIONAL");
  const rPersen = tambah("Persen sedekah (%)", i?.persen_sedekah ?? 2.5, { isian: true });
  ws.getCell(`B${rPersen}`).numFmt = "0.0#";
  const sedekah = Math.max(0, Math.round((lk * (i?.persen_sedekah ?? 2.5)) / 100));
  const rSedekah = tambah("Sedekah", { formula: `MAX(0,ROUND(B${rLk}*B${rPersen}/100,0))`, result: sedekah });
  const barisBiaya: number[] = [];
  let jmlBiaya = 0;
  for (const b of o.biaya) {
    const t = o.total[b.key];
    if (!t) continue;
    jmlBiaya += t.nilai;
    barisBiaya.push(tambah(`${b.label} (Catatan Harian)`, { formula: t.alamat, result: t.nilai }));
  }
  const bebanDraft = (i?.beban ?? []).reduce((s, b) => s + Number(b.jumlah || 0), 0);
  const lain = Math.max(0, bebanDraft - jmlBiaya);
  const rLain = tambah("Beban di luar Catatan Harian (gaji, sewa, dll.)", lain, { isian: true, ket: i ? "selisih total beban draft laporan − pengeluaran Catatan Harian; sesuaikan bila perlu" : "isi gaji, sewa, listrik, dll." });
  const bebanSum = barisBiaya.length ? `SUM(B${barisBiaya[0]}:B${barisBiaya[barisBiaya.length - 1]})+B${rLain}` : `B${rLain}`;
  const totBeban = jmlBiaya + lain;
  const rBeban = tambah("Total beban (tanpa sedekah)", { formula: bebanSum, result: totBeban }, { tebal: true });
  tambah("LABA BERSIH", { formula: `B${rLk}-B${rSedekah}-B${rBeban}`, result: lk - sedekah - totBeban }, { tebal: true });

  kepala("CEK OTOMATIS");
  const cek = (label: string, rumus: string, ok: boolean, pesanSalah: string) => {
    const r = ws.addRow([label, { formula: `IF(${rumus},"✅ OK","❌ ${pesanSalah}")`, result: ok ? "✅ OK" : `❌ ${pesanSalah}` }]);
    r.getCell(2).font = { bold: true };
  };
  cek("Persediaan awal terisi", `B${rAwal}>0`, (i?.persediaan_awal ?? 0) > 0, "isi persediaan awal");
  cek("HPP tidak minus", `B${rHpp}>=0`, hpp >= 0, "HPP minus: cek persediaan awal, pembelian, persediaan akhir");
  cek("Laba kotor ≤ penjualan", `B${rLk}<=B${rJual}`, lk <= nilai.jual, "laba kotor lebih besar dari penjualan");
  return { totalPenjualan: nilai.jual, hpp, labaKotor: lk };
}
