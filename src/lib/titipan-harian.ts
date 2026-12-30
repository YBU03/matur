// Susun tabel pergerakan titipan per tanggal (barang × tanggal) dari hasil RPC pergerakan_titipan_harian.
export type HariTitipan = { barang_id: string; tanggal: string; masuk: number; retur: number; rusak: number; koreksi: number; terjual: number; catatan: number };
export type DataHarianTitipan = { awal: Record<string, number>; hari: HariTitipan[] };
export type SelHarian = { tanggal: string; awal: number; masuk: number; retur: number; rusak: number; koreksi: number; terjual: number; sisa: number; catatan: number };

/** Daftar tanggal awal..akhir (inklusif), tidak melewati batas (mis. hari ini). */
export function daftarTanggal(awal: string, akhir: string, batas?: string) {
  const ujung = batas && batas < akhir ? batas : akhir;
  const out: string[] = [];
  const d = new Date(`${awal}T00:00:00Z`);
  while (out.length < 400) {
    const t = d.toISOString().slice(0, 10);
    if (t > ujung) break;
    out.push(t);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Baris per barang: sel per tanggal dengan stok awal hari, pergerakan, dan sisa akhir hari (kumulatif). */
export function susunHarian(data: DataHarianTitipan, barangIds: string[], tanggal: string[]) {
  const peta = new Map<string, HariTitipan>();
  for (const h of data.hari) peta.set(`${h.barang_id}|${h.tanggal}`, h);
  const hasil = new Map<string, SelHarian[]>();
  for (const id of barangIds) {
    let sisa = Number(data.awal[id] ?? 0);
    hasil.set(
      id,
      tanggal.map((t) => {
        const h = peta.get(`${id}|${t}`);
        const n = (k: keyof HariTitipan) => Number(h?.[k] ?? 0);
        const awal = sisa;
        sisa = awal + n("masuk") - n("retur") - n("rusak") + n("koreksi") - n("terjual");
        return { tanggal: t, awal, masuk: n("masuk"), retur: n("retur"), rusak: n("rusak"), koreksi: n("koreksi"), terjual: n("terjual"), sisa, catatan: n("catatan") };
      }),
    );
  }
  return hasil;
}
