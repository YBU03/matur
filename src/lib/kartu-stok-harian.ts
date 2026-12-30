// Kartu stok bahan baku per tanggal (bahan × tanggal) dari RPC kartu_stok_harian.
// Saldo akhir periode dari server; saldo harian direkonstruksi mundur dengan mutasi per tanggal.
export type BahanKartu = { bahan_id: string; nama: string; satuan: string; kategori: string | null; akhir: number; minimum: number; aktif: boolean };
export type HariKartu = { bahan_id: string; tanggal: string; masuk: number; pakai: number; kembali: number; waste: number; marketing: number; so: number; koreksi: number; keluar_lain: number };
export type DataKartuStok = { bahan: BahanKartu[]; hari: HariKartu[] };
export type SelKartu = {
  tanggal: string; awal: number; masuk: number; pakai: number; kembali: number; waste: number; marketing: number; so: number; koreksi: number; keluar_lain: number;
  /** keluar karena penjualan bersih (pakai − kembali void) */
  terjual: number; sisa: number; ada: boolean;
};

export const netKartu = (h: Omit<HariKartu, "bahan_id" | "tanggal">) =>
  Number(h.masuk) - Number(h.pakai) + Number(h.kembali) - Number(h.waste) - Number(h.marketing) + Number(h.so) + Number(h.koreksi) - Number(h.keluar_lain);

export function susunKartu(data: DataKartuStok, tanggal: string[]) {
  const peta = new Map<string, HariKartu>();
  for (const h of data.hari) peta.set(`${h.bahan_id}|${h.tanggal}`, h);
  const hasil = new Map<string, SelKartu[]>();
  for (const b of data.bahan) {
    const xs = tanggal.map((t) => peta.get(`${b.bahan_id}|${t}`));
    // mundur dari saldo akhir periode
    let sisa = Number(b.akhir);
    const sel: SelKartu[] = new Array(tanggal.length);
    for (let i = tanggal.length - 1; i >= 0; i--) {
      const h = xs[i];
      const n = (k: keyof HariKartu) => Number(h?.[k] ?? 0);
      const awal = sisa - (h ? netKartu(h) : 0);
      sel[i] = {
        tanggal: tanggal[i], awal, masuk: n("masuk"), pakai: n("pakai"), kembali: n("kembali"), waste: n("waste"), marketing: n("marketing"),
        so: n("so"), koreksi: n("koreksi"), keluar_lain: n("keluar_lain"), terjual: n("pakai") - n("kembali"), sisa, ada: !!h,
      };
      sisa = awal;
    }
    hasil.set(b.bahan_id, sel);
  }
  return hasil;
}

export type RekapPeriode = {
  awal: number; masuk: number; terjual: number; buang: number; so: number; koreksi: number; sisa: number;
};
/** Rekap awal–akhir periode satu bahan: stok awal + masuk − terjual (resep) − waste/marketing/keluar lain ± SO ± koreksi = sisa. */
export function rekapPeriode(sel: SelKartu[], akhir: number): RekapPeriode {
  const jum = (f: (s: SelKartu) => number) => sel.reduce((n, s) => n + f(s), 0);
  return {
    awal: sel[0]?.awal ?? Number(akhir),
    masuk: jum((s) => s.masuk),
    terjual: jum((s) => s.terjual),
    buang: jum((s) => s.waste + s.marketing + s.keluar_lain),
    so: jum((s) => s.so),
    koreksi: jum((s) => s.koreksi),
    sisa: sel.length ? sel[sel.length - 1].sisa : Number(akhir),
  };
}
