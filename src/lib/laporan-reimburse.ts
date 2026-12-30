import type { Baris, Transfer } from "./laporan";

/** Nominal talangan, bukan biaya kedua saat uang dikembalikan. */
export type ReimburseMitra = {
  id: string;
  tanggal: string;
  keperluan: string;
  jumlah: number;
  kategori: string;
  penerima_key: string;
  penerima_nama: string;
  sudah_tercatat: boolean;
};
export const totalReimburse = (rows: ReimburseMitra[] = [], key?: string) =>
  rows.filter((r) => !key || r.penerima_key === key).reduce((t, r) => t + Number(r.jumlah), 0);
export function biayaReimburse(rows: ReimburseMitra[] = []): Baris[] {
  const totals = new Map<string, number>();
  for (const r of rows) if (!r.sudah_tercatat)
    totals.set(r.kategori, (totals.get(r.kategori) ?? 0) + Number(r.jumlah));
  return [...totals].map(([nama, jumlah]) => ({ nama, jumlah }));
}
export function tambahBiayaReimburse(beban: Baris[], rows: ReimburseMitra[]): Baris[] {
  const result = beban.map((b) => ({ ...b }));
  for (const b of biayaReimburse(rows)) {
    const existing = result.find((x) => x.nama === b.nama);
    if (existing) existing.jumlah += b.jumlah;
    else result.push(b);
  }
  return result;
}
export function transferDenganReimburse(transfer: Transfer[], rows: ReimburseMitra[], arah = 1): Transfer[] {
  return transfer.map((t, i) => ({ ...t, jumlah: Number(t.jumlah) + arah * totalReimburse(rows, `transfer:${i + 1}`) }));
}
export function cekReimburse(rows: ReimburseMitra[], periode: string, beban: Baris[], transfer: Transfer[]): string | null {
  if (!Array.isArray(rows)) return "Rincian reimburse harus berupa daftar.";
  if (rows.length > 100) return "Maksimal 100 rincian reimburse per laporan.";
  const ids = new Set<string>();
  for (const r of rows) {
    if (!/^[0-9a-f-]{36}$/i.test(r.id) || ids.has(r.id)) return "Identitas reimburse tidak valid atau berulang.";
    ids.add(r.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.tanggal) || r.tanggal.slice(0, 7) !== periode.slice(0, 7) || !Number.isFinite(Date.parse(`${r.tanggal}T00:00:00Z`)) || new Date(`${r.tanggal}T00:00:00Z`).toISOString().slice(0, 10) !== r.tanggal)
      return "Tanggal setiap reimburse harus valid dan berada dalam bulan laporan.";
    if (!r.keperluan.trim() || r.keperluan.length > 200 || !r.kategori.trim() || r.kategori.length > 120 || typeof r.sudah_tercatat !== "boolean") return "Lengkapi keperluan dan kategori reimburse.";
    if (!Number.isSafeInteger(r.jumlah) || r.jumlah <= 0 || r.jumlah > 1e12) return "Nominal reimburse harus berupa rupiah bulat lebih dari nol.";
    const recipient = transfer[Number(r.penerima_key.split(":")[1]) - 1];
    if (!/^transfer:[1-9]\d*$/.test(r.penerima_key) || !recipient) return "Pilih penerima transfer untuk setiap reimburse.";
    if (!r.penerima_nama || r.penerima_nama !== (recipient.atas_nama || recipient.keterangan)) return "Penerima transfer berubah. Pilih kembali penerima reimburse agar tidak salah tujuan.";
  }
  for (const kategori of new Set(rows.map((r) => r.kategori))) {
    const amount = rows.filter((r) => r.kategori === kategori).reduce((t, r) => t + r.jumlah, 0);
    const expense = beban.filter((b) => b.nama === kategori).reduce((t, b) => t + Number(b.jumlah), 0);
    if (amount > expense) return `Reimburse ${kategori} melebihi biaya kategori ini. Periksa pilihan “Sudah masuk biaya operasional”.`;
  }
  return null;
}
