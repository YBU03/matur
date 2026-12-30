// Analisis Menu & Jam: tipe hasil RPC analisis_menu_jam + penyusun tabel (murni, diuji).
export type MenuQty = {
  menu_id: string; nama: string; kategori: string; induk: string; qty: number; omzet: number; hpp: number | null; transaksi: number;
  varian: { varian: string; qty: number }[] | null; per_outlet: Record<string, number> | null;
};
export type HasilMenuJam = {
  dari: string; sampai: string; hpp: boolean;
  outlets: { id: string; nama: string }[];
  menu: MenuQty[];
  harian: { tanggal: string; menu_id: string; outlet_id: string; qty: number; omzet: number }[];
  jam: { jam: number; transaksi: number; omzet: number; hari: number }[];
  hari_jam: { hari: number; jam: number; transaksi: number; omzet: number }[];
  tanggal_jam: { tanggal: string; jam: number; transaksi: number; omzet: number }[];
  jumlah_hari: number;
  jumlah_hari_minggu: Record<string, number> | null;
};
export type FilterMenuJam = { dari: string; sampai: string; outlet_ids: string[]; kanal: string; menu_ids: string[] };

export const NAMA_HARI: Record<number, string> = { 1: "Senin", 2: "Selasa", 3: "Rabu", 4: "Kamis", 5: "Jumat", 6: "Sabtu", 7: "Minggu" };
export const labelJam = (j: number) => `${String(j).padStart(2, "0")}.00–${String((j + 1) % 24).padStart(2, "0")}.00`;

export function daftarTanggal(dari: string, sampai: string) {
  const out: string[] = [];
  for (let t = Date.parse(dari + "T00:00:00Z"); t <= Date.parse(sampai + "T00:00:00Z"); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** Tabel rekap menu terpilih per hari: baris = tanggal, kolom = menu (qty), plus total qty & omzet per hari. */
export function rekapHarian(h: HasilMenuJam, menuIds: string[], outletIds: string[] = []) {
  const nama = new Map(h.menu.map((m) => [m.menu_id, m.nama]));
  const filt = h.harian.filter((x) => !outletIds.length || outletIds.includes(x.outlet_id));
  const peta = new Map<string, { qty: number; omzet: number }>();
  for (const x of filt) {
    const k = `${x.tanggal}|${x.menu_id}`;
    const v = peta.get(k) ?? { qty: 0, omzet: 0 };
    v.qty += Number(x.qty);
    v.omzet += Number(x.omzet);
    peta.set(k, v);
  }
  const kolom = menuIds.map((id) => ({ id, nama: nama.get(id) ?? "Menu" }));
  const baris = daftarTanggal(h.dari, h.sampai).map((t) => {
    const qty = kolom.map((k) => peta.get(`${t}|${k.id}`)?.qty ?? 0);
    const omzet = kolom.reduce((n, k) => n + (peta.get(`${t}|${k.id}`)?.omzet ?? 0), 0);
    return { tanggal: t, qty, total: qty.reduce((a, b) => a + b, 0), omzet };
  });
  const total = kolom.map((_, i) => baris.reduce((n, b) => n + b.qty[i], 0));
  return { kolom, baris, total, totalQty: total.reduce((a, b) => a + b, 0), totalOmzet: baris.reduce((n, b) => n + b.omzet, 0) };
}

/** Ringkasan jam ramai: per jam (rata-rata transaksi per hari buka), jam tersibuk, dan matriks hari × jam (rata-rata). */
export function ringkasJam(h: HasilMenuJam) {
  const jam = [...h.jam].sort((a, b) => a.jam - b.jam).map((j) => ({ ...j, rata: h.jumlah_hari ? Number(j.transaksi) / h.jumlah_hari : 0 }));
  const puncak = [...jam].sort((a, b) => Number(b.transaksi) - Number(a.transaksi)).slice(0, 3);
  const totalTrx = jam.reduce((n, j) => n + Number(j.transaksi), 0);
  const hariJam = h.hari_jam.map((c) => ({ ...c, rata: Number(c.transaksi) / Math.max(1, Number(h.jumlah_hari_minggu?.[String(c.hari)] ?? 1)) }));
  return { jam, puncak, totalTrx, hariJam };
}
