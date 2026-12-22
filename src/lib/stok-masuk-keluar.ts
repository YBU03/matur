// Ringkasan "Stok Masuk–Keluar" per bahan untuk satu lokasi & periode (hanya hitungan tampilan; sumber = mutasi resmi).

export type HariOutlet = {
  bahan_id: string;
  tanggal: string;
  masuk: number;
  pakai: number;
  kembali: number;
  waste: number;
  marketing: number;
  so: number;
  koreksi: number;
  keluar_lain: number;
};
export type KartuOutlet = {
  bahan: { bahan_id: string; nama: string; satuan: string; kategori: string | null; akhir: number; aktif?: boolean }[];
  hari: HariOutlet[];
};
export type GerakGudang = {
  periode: { p: string; b: string; masuk: number; keluar: number; waste: number; sesuai: number; lain: number }[];
  saldo: Record<string, [number, number]>;
};
export type BahanInfo = { id: string; nama: string; kategori: string | null; satuan_pakai: string; hargaPakai: number };

export type BarisStok = {
  /** nomor daftar barang (urutan PDF) */
  no?: number;
  bahan_id: string;
  nama: string;
  kategori: string;
  satuan: string;
  awal: number;
  masuk: number;
  /** keluar karena penjualan (pemakaian resep dikurangi void) atau kiriman ke outlet (gudang) */
  terjual: number;
  waste: number;
  /** transfer / marketing / keluar lain */
  lain: number;
  /** penyesuaian SO + koreksi (bertanda) */
  so: number;
  akhir: number;
  nilai: number;
  harga: number;
};

const n = (v: unknown) => Number(v) || 0;
const bulat = (v: number) => Math.round(v * 1000) / 1000;

/** Outlet: dari RPC kartu_stok_harian. Stok awal = akhir − perubahan bersih selama periode. */
export function ringkasOutlet(k: KartuOutlet, harga: Map<string, number>): BarisStok[] {
  const per = new Map<string, Omit<BarisStok, "bahan_id" | "nama" | "kategori" | "satuan" | "awal" | "akhir" | "nilai" | "harga">>();
  for (const h of k.hari) {
    const x = per.get(h.bahan_id) ?? { masuk: 0, terjual: 0, waste: 0, lain: 0, so: 0 };
    x.masuk += n(h.masuk);
    x.terjual += n(h.pakai) - n(h.kembali);
    x.waste += n(h.waste);
    x.lain += n(h.marketing) + n(h.keluar_lain);
    x.so += n(h.so) + n(h.koreksi);
    per.set(h.bahan_id, x);
  }
  return k.bahan.map((b) => {
    const x = per.get(b.bahan_id) ?? { masuk: 0, terjual: 0, waste: 0, lain: 0, so: 0 };
    const akhir = n(b.akhir);
    const awal = akhir - (x.masuk - x.terjual - x.waste - x.lain + x.so);
    const hp = harga.get(b.bahan_id) ?? 0;
    return {
      bahan_id: b.bahan_id,
      nama: b.nama,
      kategori: b.kategori ?? "Lainnya",
      satuan: b.satuan,
      awal: bulat(awal),
      masuk: bulat(x.masuk),
      terjual: bulat(x.terjual),
      waste: bulat(x.waste),
      lain: bulat(x.lain),
      so: bulat(x.so),
      akhir: bulat(akhir),
      harga: hp,
      nilai: Math.round(akhir * hp),
    };
  });
}

/** Gudang: dari RPC pergerakan_stok_gudang (saldo [awal, akhir] + baris periode). */
export function ringkasGudang(g: GerakGudang, bahan: BahanInfo[]): BarisStok[] {
  const per = new Map<string, { masuk: number; keluar: number; waste: number; sesuai: number; lain: number }>();
  for (const r of g.periode) {
    const x = per.get(r.b) ?? { masuk: 0, keluar: 0, waste: 0, sesuai: 0, lain: 0 };
    x.masuk += n(r.masuk);
    x.keluar += n(r.keluar);
    x.waste += n(r.waste);
    x.sesuai += n(r.sesuai);
    x.lain += n(r.lain);
    per.set(r.b, x);
  }
  return bahan
    .filter((b) => g.saldo[b.id] || per.has(b.id))
    .map((b) => {
      const [awal, akhir] = g.saldo[b.id] ?? [0, 0];
      const x = per.get(b.id) ?? { masuk: 0, keluar: 0, waste: 0, sesuai: 0, lain: 0 };
      return {
        bahan_id: b.id,
        nama: b.nama,
        kategori: b.kategori ?? "Lainnya",
        satuan: b.satuan_pakai,
        awal: bulat(n(awal)),
        masuk: bulat(x.masuk),
        terjual: bulat(Math.abs(x.keluar)),
        waste: bulat(Math.abs(x.waste)),
        lain: bulat(-x.lain),
        so: bulat(x.sesuai),
        akhir: bulat(n(akhir)),
        harga: b.hargaPakai,
        nilai: Math.round(n(akhir) * b.hargaPakai),
      };
    });
}

/** Harian satu bahan (outlet) dengan saldo berjalan, untuk rincian saat baris diklik. */
export function harianBahan(k: KartuOutlet, bahanId: string, awal: number) {
  let sisa = awal;
  return k.hari
    .filter((h) => h.bahan_id === bahanId)
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal))
    .map((h) => {
      const masuk = n(h.masuk);
      const terjual = n(h.pakai) - n(h.kembali);
      const waste = n(h.waste);
      const lain = n(h.marketing) + n(h.keluar_lain);
      const so = n(h.so) + n(h.koreksi);
      sisa = bulat(sisa + masuk - terjual - waste - lain + so);
      return { tanggal: h.tanggal, masuk, terjual: bulat(terjual), waste, lain, so, sisa };
    });
}
