// M5b-4: isi_data_simulasi & hapus_data_simulasi (Owner). Data mode 'simulasi' untuk latihan/demonstrasi laporan.
// Catatan: PG memakai setseed(0.42)+random(); generator acak MySQL/Node berbeda, jadi ISI data tidak identik dengan PG
// (jumlah hari, struktur, aturan dan konsistensi sama). Uji memeriksa struktur, bukan nilai acak.
import { catatOutlet } from "../siaran";
import { randomUUID } from "node:crypto";
import { GalatRpc, hariIniWib, q, satu, tambahHari, tengahMalamWib, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { hapus, sisip } from "./tulis";

const SIM = "simulasi";
const dt = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const isodow = (tgl: string) => { const w = new Date(`${tgl}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
const hariKe = (tgl: string) => Number(tgl.slice(8, 10));

/** hapus_data_simulasi(p_outlet) */
export async function hapusDataSimulasi(k: Konteks, a: { p_outlet: string | null }) {
  if (!(await punyaPeran(k, ["owner"]))) throw new GalatRpc("Hanya Owner");
  const o = a.p_outlet;
  const trx = "SELECT id FROM transaksi WHERE outlet_id = ? AND mode = 'simulasi'";
  await k.c.query(`DELETE FROM pembayaran WHERE transaksi_id IN (SELECT id FROM (${trx}) x)`, [o]);
  await k.c.query(`DELETE FROM item_transaksi WHERE transaksi_id IN (SELECT id FROM (${trx}) x)`, [o]);
  await k.c.query("DELETE FROM transaksi WHERE outlet_id = ? AND mode = 'simulasi'", [o]);
  for (const t of ["biaya_outlet", "penjualan_manual", "produk_keluar"]) await hapus(k, t, "outlet_id = ? AND mode = 'simulasi'", [o]);
  await k.c.query("DELETE FROM sesi_kas WHERE outlet_id = ? AND mode = 'simulasi'", [o]);
  await k.c.query("DELETE FROM mutasi_stok WHERE outlet_id = ? AND mode = 'simulasi'", [o]);
  await hapus(k, "stok", "outlet_id = ? AND mode = 'simulasi'", [o]);
  await catatOutlet(k, o, ["transaksi", "item_transaksi", "pembayaran", "sesi_kas", "mutasi_stok"]);
  return null;
}

/** PRNG ber-seed (mulberry32) — pengganti setseed(0.42)/random(). */
function acak(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** isi_data_simulasi(p_outlet) */
export async function isiDataSimulasi(k: Konteks, a: { p_outlet: string | null }) {
  if (!(await punyaPeran(k, ["owner"]))) throw new GalatRpc("Hanya Owner");
  const o = a.p_outlet;
  await hapusDataSimulasi(k, { p_outlet: o });
  const random = acak(Math.floor(0.42 * 2 ** 31));
  const hariIni = hariIniWib(), awal = `${hariIni.slice(0, 7)}-01`;
  const kasir = (await q(k, "SELECT DISTINCT pengguna_id FROM penugasan WHERE outlet_id = ? AND peran IN ('kasir','spv')", [o])).map((r) => String(r.pengguna_id));
  if (!kasir.length) throw new GalatRpc("Outlet belum punya akun kasir/SPV");
  const menus = (await q(k, "SELECT id FROM menu WHERE mode = 'asli' AND deleted_at IS NULL AND aktif")).map((r) => String(r.id));
  if (!menus.length) throw new GalatRpc("Belum ada menu aktif");
  const qrisDinamis = !!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND qris_mode = 'dinamis'", [o]));
  const kategori = async (pola: string) => (await satu(k, "SELECT id FROM kategori_biaya WHERE LOWER(nama) LIKE ? LIMIT 1", [pola]))?.id ?? null;
  const [katEs, katGalon, katBahan, katListrik, katMarketing] = [await kategori("%es kristal%"), await kategori("%galon%"), await kategori("%bahan baku%"), await kategori("%listrik%"), await kategori("%marketing%")];
  const menuCache = new Map<string, Record<string, unknown>>();
  const ambilMenu = async (id: string) => {
    if (!menuCache.has(id)) {
      const m = (await satu(k, `SELECT m.*, CAST(COALESCE((SELECT ROUND(SUM(r.takaran * b.harga_pokok)) FROM resep r JOIN bahan b ON b.id = r.bahan_id
        WHERE r.menu_id = m.id AND r.deleted_at IS NULL AND r.varian_id IS NULL), 0) AS SIGNED) hpp_resep FROM menu m WHERE m.id = ?`, [id]))!;
      menuCache.set(id, m);
    }
    return menuCache.get(id)!;
  };
  const namaKasir = new Map<string, string | null>();
  for (const u of kasir) namaKasir.set(u, ((await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [u]))?.nama as string) ?? null);
  const biaya = (tanggal: string, kat: unknown, jumlah: number, ket: string, sumber: string, sesi: string | null) =>
    kat == null ? Promise.resolve() : sisip(k, "biaya_outlet", { mode: SIM, outlet_id: o, tanggal, kategori_id: kat, jumlah, keterangan: ket, sumber, ...(sesi ? { sesi_kas_id: sesi } : {}) }).then(() => undefined);

  let jmlTrx = 0, jmlHari = 0;
  for (let d = awal; d <= hariIni; d = tambahHari(d, 1)) {
    jmlHari++;
    let nomor = 0;
    const tengah = Date.parse(`${tengahMalamWib(d).replace(" ", "T")}Z`);
    for (let sh = 1; sh <= 2; sh++) {
      if (d === hariIni && sh === 2) break;
      const ksr = kasir[(hariKe(d) + sh) % kasir.length];
      const mulai = tengah + (sh === 1 ? 8 : 15) * 3600000;
      const sesi = randomUUID();
      await k.c.query("INSERT INTO sesi_kas (id, mode, outlet_id, kasir_id, nama_kasir, dibuka_at, ditutup_at, modal_laci) VALUES (?, 'simulasi', ?, ?, ?, ?, ?, 200000)",
        [sesi, o, ksr, namaKasir.get(ksr), dt(mulai), dt(mulai + 7 * 3600000)]);
      const n = 8 + Math.floor(random() * 10) + (isodow(d) >= 5 ? 6 : 0);
      for (let i = 1; i <= n; i++) {
        nomor++;
        const kanal = random() < 0.72 ? "langsung" : random() < 0.5 ? "gofood" : random() < 0.6 ? "grabfood" : "shopeefood";
        const t = randomUUID();
        await k.c.query(`INSERT INTO transaksi (id, mode, outlet_id, sesi_kas_id, nomor, kanal, tipe, subtotal, total, status, status_pesanan, created_at, client_id)
          VALUES (?, 'simulasi', ?, ?, ?, ?, ?, 0, 0, 'lunas', 'diambil', ?, UUID())`, [t, o, sesi, nomor, kanal, random() < 0.6 ? "dine_in" : "take_away", dt(mulai + Math.floor(random() * 410) * 60000)]);
        let sub = 0, hpp = 0;
        const jml = 1 + Math.floor(random() * 3);
        for (let j = 0; j < jml; j++) {
          const m = await ambilMenu(menus[Math.floor(random() * menus.length)]);
          const qty = 1 + Math.floor(random() * 2);
          const harga = kanal === "langsung" ? Number(m.harga_langsung) : Number(m.harga_ojol) || Number(m.harga_langsung);
          const h = Number(m.titipan) === 1 ? Number(m.harga_titip ?? 0) : Number(m.hpp_resep);
          await k.c.query("INSERT INTO item_transaksi (id, transaksi_id, menu_id, nama, qty, harga, hpp_teoritis) VALUES (UUID(), ?, ?, ?, ?, ?, ?)", [t, m.id, m.nama, qty, harga, h]);
          sub += harga * qty; hpp += qty * h;
        }
        await k.c.query("UPDATE transaksi SET subtotal = ?, total = ?, hpp_teoritis = ? WHERE id = ?", [sub, sub, hpp, t]);
        const metode = kanal !== "langsung" ? "qris" : random() < 0.55 ? "tunai" : "qris";
        // pemicu pembayaran.qris_menunggu_konfigurasi (cek_qris_belum_aktif)
        if (metode === "qris" && qrisDinamis) throw new GalatRpc("QRIS dinamis menunggu konfigurasi penyedia. Pilih metode lain");
        await k.c.query("INSERT INTO pembayaran (id, transaksi_id, metode, nominal, diterima) VALUES (UUID(), ?, ?, ?, ?)", [t, metode, sub, metode === "tunai" ? sub : null]);
        jmlTrx++;
      }
      if (sh === 1) {
        await biaya(d, katEs, 24000, "Es kristal 3 karung", "laci", sesi);
        if (hariKe(d) % 3 === 0) await biaya(d, katGalon, 30000, "Galon 5 buah", "laci", sesi);
      }
      const tunai = Number((await satu(k, "SELECT COALESCE(SUM(p.nominal), 0) n FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id WHERE t.sesi_kas_id = ? AND p.metode = 'tunai'", [sesi]))!.n)
        - Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) n FROM biaya_outlet WHERE sesi_kas_id = ? AND sumber = 'laci'", [sesi]))!.n);
      const selisih = hariKe(d) % 5 === 0 ? -5000 : 0;
      await k.c.query("UPDATE sesi_kas SET ditutup_at = ?, seharusnya = ?, setoran = ?, selisih = ? WHERE id = ?", [dt(mulai + 7 * 3600000), tunai, tunai + selisih, selisih, sesi]);
    }
    if (isodow(d) === 1) await biaya(d, katBahan, 850000, "Belanja bahan baku mingguan (susu, gula aren)", "pusat", null);
    if (d === awal) {
      await biaya(d, katListrik, 350000, "Token listrik", "pusat", null);
      await biaya(d, katMarketing, 1500000, "Fee endorse @kulinerpurbalingga", "pusat", null);
    }
    if (d < hariIni && hariKe(d) % 2 === 0) {
      const jual = (await satu(k, `SELECT CAST(ROUND(COALESCE(SUM(subtotal), 0) * 0.8) AS SIGNED) n FROM transaksi WHERE outlet_id = ? AND mode = 'simulasi' AND kanal = 'gofood'
        AND created_at >= ? AND created_at < ?`, [o, tengahMalamWib(d), tengahMalamWib(tambahHari(d, 1))]))!.n;
      await sisip(k, "penjualan_manual", { mode: SIM, outlet_id: o, tanggal: d, kanal: "gofood", jenis: "platform", jumlah: jual, keterangan: "Dashboard GoFood (net setelah komisi)", nama_pembuat: "Simulasi" });
    }
    if (hariKe(d) === 7) await sisip(k, "penjualan_manual", { mode: SIM, outlet_id: o, tanggal: d, kanal: "tunai", jenis: "koreksi", jumlah: -18000, keterangan: "Transaksi dobel, uang dikembalikan", nama_pembuat: "Simulasi" });
    if (hariKe(d) === 5 || hariKe(d) === 12) {
      const pilih = [...menus].map((id) => ({ id, r: random() })).sort((x, y) => x.r - y.r).slice(0, 2);
      const items = [];
      let nilai = 0;
      for (const p of pilih) { const m = await ambilMenu(p.id); items.push({ menu_id: m.id, nama: m.nama, qty: 2, hpp: 6000, harga: Number(m.harga_langsung) }); nilai += 2 * Number(m.harga_langsung); }
      await sisip(k, "produk_keluar", { mode: SIM, outlet_id: o, tanggal: d, jenis: "endorse", penerima: "@jajanpurbalingga", items, total_hpp: 12000 * items.length, nilai_jual: nilai, catatan: "Konten reels 1x", nama_pembuat: "Simulasi" });
    }
  }
  await k.c.query(`INSERT INTO mutasi_stok (id, mode, outlet_id, bahan_id, jumlah, jenis, keterangan, created_at)
    SELECT UUID(), 'simulasi', ?, b.id, GREATEST(COALESCE(b.stok_min, 0), 1) * 8, 'opname', 'Stok awal (simulasi)', ? FROM bahan b WHERE b.mode = 'asli' AND b.deleted_at IS NULL`, [o, tengahMalamWib(awal)]);
  for (let g = awal; g <= hariIni; g = tambahHari(g, 1)) {
    if (isodow(g) !== 1) continue;
    await k.c.query(`INSERT INTO mutasi_stok (id, mode, outlet_id, bahan_id, jumlah, jenis, keterangan, created_at)
      SELECT UUID(), 'simulasi', ?, b.id, GREATEST(COALESCE(b.stok_min, 0), 1) * 5, 'kiriman_masuk', 'Kiriman gudang mingguan (simulasi)', ? FROM bahan b WHERE b.mode = 'asli' AND b.deleted_at IS NULL`,
    [o, dt(Date.parse(`${tengahMalamWib(g).replace(" ", "T")}Z`) + 7 * 3600000)]);
  }
  await k.c.query(`INSERT INTO mutasi_stok (id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan, created_at)
    SELECT UUID(), 'simulasi', ?, r.bahan_id, -SUM(r.takaran * i.qty), 'pemakaian', t.id, CONCAT('POS #', t.nomor), t.created_at
      FROM transaksi t JOIN item_transaksi i ON i.transaksi_id = t.id JOIN resep r ON r.menu_id = i.menu_id AND r.deleted_at IS NULL AND r.varian_id IS NULL
     WHERE t.outlet_id = ? AND t.mode = 'simulasi' GROUP BY t.id, t.nomor, t.created_at, r.bahan_id`, [o, o]);
  for (const r of await q(k, "SELECT bahan_id, CAST(SUM(jumlah) AS CHAR) j FROM mutasi_stok WHERE mode = 'simulasi' AND outlet_id = ? GROUP BY bahan_id", [o]))
    await sisip(k, "stok", { mode: SIM, outlet_id: o, bahan_id: r.bahan_id, jumlah: r.j });
  await catatOutlet(k, o, ["transaksi", "item_transaksi", "pembayaran", "sesi_kas", "mutasi_stok"]);
  return { hari: jmlHari, transaksi: jmlTrx };
}
