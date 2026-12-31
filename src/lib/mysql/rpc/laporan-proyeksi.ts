// M4e: port laporan_rincian_halaman (SECURITY DEFINER) dan proyeksi_laporan (SECURITY INVOKER → tabel lewat aman()).
import { createHash } from "node:crypto";
import { aman, aturanTutupBuku, awalBulan, awalOp, bulanDepan, GalatRpc, q, satu, tambahHari, tglOpSql, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { peranDiOutlet, urutNama, waktuPgJson } from "./umum";

type Json = Record<string, unknown>;
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const num = (v: unknown) => (v == null ? null : Number(v));
const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const ambilTeks = (o: unknown, kk: string): string | null => { const v = objek(o) ? o[kk] : undefined; return v == null ? null : typeof v === "string" ? v : JSON.stringify(v); };
const angkaPg = (s: string | null, tipe: "integer" | "bigint") => {
  if (s == null) return null;
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type ${tipe}: "${s}"`);
  return Number(s);
};
/** timestamptz::text (zona sesi UTC): "YYYY-MM-DD HH:MM:SS[.ffffff]+00" */
const teksWaktuPg = (v: unknown) => { const s = String(v); const [d, j] = s.split(" "); const [h, f = ""] = j.split("."); const fr = f.replace(/0+$/, ""); return `${d} ${h}${fr ? "." + fr : ""}+00`; };
const wibDate = (v: unknown) => new Date(new Date(String(v).replace(" ", "T").slice(0, 19) + "Z").getTime() + 7 * 36e5);

/** laporan_rincian_halaman(p_jenis, p_outlet, p_dari, p_sampai, p_mode, p_bahan, p_offset, p_limit, p_sidik) */
export async function laporanRincianHalaman(k: Konteks, a: { p_jenis: string | null; p_outlet: string | null; p_dari: string | null; p_sampai: string | null; p_mode?: string | null;
  p_bahan?: string | null; p_offset?: number | null; p_limit?: number | null; p_sidik?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode;
  const off = a.p_offset === undefined ? 0 : a.p_offset, lim = a.p_limit === undefined ? 100 : a.p_limit;
  const bahan = a.p_bahan ?? null, o = a.p_outlet;
  const { p_dari: da, p_sampai: sa } = a;
  if (da != null && sa != null && sa < da) throw new GalatRpc("Tanggal akhir sebelum tanggal awal");
  if (da != null && sa != null && (Date.parse(sa) - Date.parse(da)) / 864e5 > 400) throw new GalatRpc("Rentang maksimal 400 hari");
  if (o == null) {
    if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance", "admin_gudang", "hrd"]))) throw new GalatRpc("Tidak diizinkan");
  } else if (!(((await punyaPeran(k, ["owner", "admin_pusat", "finance", "admin_gudang", "manajer_area", "hrd"])) && (await bolehOutlet(k, o))) || (await peranDiOutlet(k, o, ["spv"]))))
    throw new GalatRpc("Tidak diizinkan");
  const jenis = a.p_jenis;
  if (jenis == null || !["transaksi", "mutasi_barang"].includes(jenis)) throw new GalatRpc("Jenis rincian tidak didukung");
  if (jenis === "transaksi" && o == null) throw new GalatRpc("Pilih outlet untuk laporan penjualan");
  if (lim == null || lim < 1 || lim > 500 || off == null || off < 0) throw new GalatRpc("Halaman tidak valid");
  const sin = await q(k, `SELECT outlet_id, ${o == null ? "gudang_revisi" : "revisi"} r FROM sinyal_dashboard ${o != null ? "WHERE outlet_id = ?" : ""} ORDER BY outlet_id`, o != null ? [o] : []);
  const sidik = md5(sin.map((s) => `${s.outlet_id}:${s.r}`).join(","));
  if (a.p_sidik != null && a.p_sidik !== sidik) throw new GalatRpc("Data berubah. Muat ulang laporan sebelum melanjutkan agar rincian tetap konsisten.");
  if (da == null || sa == null || mode == null) return { rows: [], total: 0, sidik };
  const aturan = await aturanTutupBuku(k);
  const ta = awalOp(da, aturan), tb = awalOp(tambahHari(sa, 1), aturan);
  if (jenis === "transaksi") {
    const n = Number((await satu(k, "SELECT COUNT(*) n FROM transaksi WHERE outlet_id = ? AND mode = ? AND created_at >= ? AND created_at < ?", [o, mode, ta, tb]))!.n);
    const tx = await q(k, `SELECT t.*, s.nama_kasir FROM (SELECT * FROM transaksi WHERE outlet_id = ? AND mode = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?) t
      LEFT JOIN sesi_kas s ON s.id = t.sesi_kas_id ORDER BY t.created_at DESC, t.id DESC`, [o, mode, ta, tb, lim, off]);
    const namaOutlet = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [o]))?.nama ?? null;
    const rows: Json[] = [];
    for (const t of tx) {
      const sp = jsonCol(t.sumber_penjualan) as Json | null;
      const it = await q(k, "SELECT qty, nama FROM item_transaksi i WHERE i.transaksi_id = ?", [t.id]);
      const by = await q(k, "SELECT CAST(metode AS CHAR) metode, nominal FROM pembayaran p WHERE p.transaksi_id = ?", [t.id]);
      const dibayar = by.reduce((s, p) => s + Number(p.nominal), 0);
      const w = wibDate(t.created_at); const p2 = (x: number) => String(x).padStart(2, "0");
      const metode = [...new Set(by.map((p) => String(p.metode)))].sort(urutNama);
      rows.push({
        id: t.id, waktu: waktu(t.created_at), nomor: num(t.nomor), dihapus_alasan: t.dihapus_alasan ?? null, dihapus_at: waktu(t.dihapus_at),
        kanal: sp == null ? t.kanal : null, tipe: sp == null ? (t.tipe ?? null) : null, kasir: t.nama_kasir ?? null, pelanggan: t.pelanggan ?? null,
        item: ambilTeks(sp, "products") ?? (it.length ? it.map((i) => (i.qty == null || i.nama == null ? null : `${Number(i.qty)}x ${i.nama}`)).filter((x) => x != null).join(", ") || null : null),
        outlet: namaOutlet, ref: ambilTeks(sp, "ref") ?? `POS-${p2(w.getUTCDate())}${p2(w.getUTCMonth() + 1)}${String(w.getUTCFullYear()).slice(2)}-${t.nomor}`,
        nomor_sumber: ambilTeks(sp, "no"), qty: angkaPg(ambilTeks(sp, "qty"), "integer") ?? it.reduce((s, i) => s + Number(i.qty), 0),
        pajak: angkaPg(ambilTeks(sp, "pajak"), "bigint") ?? 0, service_charge: angkaPg(ambilTeks(sp, "service_charge"), "bigint") ?? 0, penyesuaian: angkaPg(ambilTeks(sp, "penyesuaian"), "bigint") ?? 0,
        dibayar, terakhir_dibayar: t.status === "lunas" ? (sp != null ? w.toISOString().slice(0, 10) : teksWaktuPg(t.created_at)) : null,
        sisa: Math.max(Number(t.total) - dibayar, 0), sumber: ambilTeks(sp, "file"), metode_sumber: ambilTeks(sp, "method"),
        subtotal: num(t.subtotal), diskon: num(t.diskon), total: num(t.total), metode: metode.length ? metode.join(" + ") : null, status: t.status, alasan: t.void_alasan ?? null,
        void_oleh: t.void_nama ?? (t.void_oleh != null ? ((await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [t.void_oleh]))?.nama ?? null) : null), kategori: t.void_kategori ?? null, void_at: waktu(t.void_at),
      });
    }
    return { rows, total: n, sidik };
  }
  const n = Number((await satu(k, `SELECT COUNT(*) n FROM mutasi_stok m JOIN bahan b ON b.id = m.bahan_id WHERE m.mode = ? AND m.outlet_id <=> ? AND m.created_at >= ? AND m.created_at < ? ${bahan != null ? "AND m.bahan_id = ?" : ""}`,
    [mode, o, ta, tb, ...(bahan != null ? [bahan] : [])]))!.n);
  const rows = await q(k, `SELECT m.created_at, b.nama bahan, b.satuan_pakai, m.jenis, CAST(m.jumlah AS CHAR) jumlah, m.keterangan, u.nama oleh FROM
      (SELECT * FROM mutasi_stok WHERE mode = ? AND outlet_id <=> ? AND created_at >= ? AND created_at < ? ${bahan != null ? "AND bahan_id = ?" : ""} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?) m
      JOIN bahan b ON b.id = m.bahan_id LEFT JOIN pengguna u ON u.id = m.dibuat_oleh ORDER BY m.created_at DESC, m.id DESC`, [mode, o, ta, tb, ...(bahan != null ? [bahan] : []), lim, off]);
  return { rows: rows.map((m) => ({ waktu: waktu(m.created_at), bahan: m.bahan, satuan: m.satuan_pakai, jenis: m.jenis, masuk: Math.max(Number(m.jumlah), 0), keluar: Math.max(-Number(m.jumlah), 0),
    keterangan: m.keterangan ?? null, oleh: m.oleh ?? null })), total: n, sidik };
}

/** round(subtotal * tunai / semua) setengah menjauhi nol, presisi pecahan eksak */
function bagiBulat(subtotal: number, tunai: number, semua: number) {
  const pembilang = BigInt(Math.round(subtotal)) * BigInt(Math.round(tunai)), penyebut = BigInt(Math.round(semua));
  const nol = BigInt(0), dua = BigInt(2);
  const neg = (pembilang < nol) !== (penyebut < nol);
  const ap = pembilang < nol ? -pembilang : pembilang, bp = penyebut < nol ? -penyebut : penyebut;
  const hasil = (dua * ap + bp) / (dua * bp);
  return Number(neg ? -hasil : hasil);
}

/** proyeksi_laporan(p_outlet, p_periode, p_mode) — SECURITY INVOKER */
export async function proyeksiLaporan(k: Konteks, a: { p_outlet: string | null; p_periode: string | null; p_mode?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode;
  const o = a.p_outlet;
  const aturan = await aturanTutupBuku(k);
  // p_periode NULL: semua pembanding tanggal bernilai NULL (tak ada baris), sama seperti PostgreSQL.
  const m0 = a.p_periode == null ? null : awalBulan(a.p_periode), m1 = m0 == null ? null : bulanDepan(m0);
  const ta = m0 == null ? null : awalOp(m0, aturan), tb = m1 == null ? null : awalOp(m1, aturan);
  const trx = await q(k, `SELECT t.id, CAST(t.kanal AS CHAR) kanal, t.subtotal, t.diskon, t.total, ${tglOpSql("t.created_at", aturan)} tgl FROM ${aman("transaksi")} t
    WHERE t.outlet_id = ? AND t.mode = ? AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ?`, [o, mode, ta, tb]);
  const langsung = trx.filter((t) => t.kanal === "langsung").map((t) => String(t.id));
  const by = langsung.length ? await q(k, `SELECT transaksi_id, CAST(metode AS CHAR) metode, nominal FROM ${aman("pembayaran")} p WHERE p.transaksi_id IN (?)`, [langsung]) : [];
  const pend = new Map<string, number>();
  const tambah = (kk: string, v: number) => pend.set(kk, (pend.get(kk) ?? 0) + v);
  for (const t of trx) {
    const sub = Number(t.subtotal);
    if (t.kanal !== "langsung") { tambah(String(t.kanal), sub); continue; }
    const xs = by.filter((p) => p.transaksi_id === t.id);
    const semua = xs.reduce((s, p) => s + Number(p.nominal), 0), tunai = xs.filter((p) => p.metode === "tunai").reduce((s, p) => s + Number(p.nominal), 0);
    const v = semua > 0 ? bagiBulat(sub, tunai, semua) : sub;
    tambah("tunai", v); tambah("non_tunai", sub - v);
  }
  const kir = (await q(k, `SELECT k.diterima_at, k.total FROM ${aman("kiriman")} k WHERE k.outlet_id = ? AND k.mode = ? AND k.status = 'diterima' AND k.diterima_at >= ? AND k.diterima_at < ?`, [o, mode, ta, tb]))
    .map((x) => ({ tgl: wibDate(x.diterima_at).toISOString().slice(0, 10), total: Number(x.total) }));
  const bia = (await q(k, `SELECT CAST(bo.tanggal AS CHAR) tgl, kb.nama, kb.urutan, kb.grup, bo.jumlah, bo.sumber FROM ${aman("biaya_outlet")} bo JOIN ${aman("kategori_biaya")} kb ON kb.id = bo.kategori_id
    WHERE bo.outlet_id = ? AND bo.mode = ? AND bo.deleted_at IS NULL AND bo.tanggal >= ? AND bo.tanggal < ?`, [o, mode, m0, m1])).map((b) => ({ nama: String(b.nama), urutan: Number(b.urutan), grup: String(b.grup), sumber: b.sumber as string | null, jumlah: Number(b.jumlah), tgl: String(b.tgl) }));
  const beban = bia.filter((b) => b.grup === "beban"), hpp = bia.filter((b) => b.grup === "hpp");
  const nilai = (await satu(k, `SELECT ROUND(COALESCE(SUM(GREATEST(COALESCE(s.jumlah, 0) - COALESCE((SELECT SUM(m.jumlah) FROM ${aman("mutasi_stok")} m WHERE m.mode = ? AND m.outlet_id = ? AND m.bahan_id = bh.id AND m.created_at >= ?), 0), 0)
      * COALESCE(NULLIF(CAST(bh.harga_jual_gudang AS DECIMAL(65,30)), 0), bh.harga_beli, 0) / NULLIF(bh.konversi, 0)), 0)) v
    FROM ${aman("bahan")} bh LEFT JOIN ${aman("stok")} s ON s.bahan_id = bh.id AND s.outlet_id = ? AND s.mode = ? WHERE bh.mode = ? AND bh.deleted_at IS NULL`, [mode, o, tb, o, mode, mode]))!.v;
  const op = await satu(k, `SELECT CAST(o.tanggal AS CHAR) tanggal, o.total_nilai FROM ${aman("opname")} o WHERE o.outlet_id = ? AND o.mode = ? AND o.tanggal >= ? AND o.tanggal < ? ORDER BY o.tanggal DESC, o.created_at DESC LIMIT 1`, [o, mode, m0, m1]);
  const sumKir = kir.reduce((s, x) => s + x.total, 0), sumHpp = hpp.reduce((s, x) => s + x.jumlah, 0);
  const rinciHpp = new Map<string, number>(); for (const h of hpp) rinciHpp.set(String(h.nama), (rinciHpp.get(String(h.nama)) ?? 0) + h.jumlah);
  const gb = new Map<string, { u: number; j: number }>();
  for (const b of beban) { const x = gb.get(String(b.nama)) ?? { u: Number(b.urutan), j: 0 }; x.u = Math.min(x.u, Number(b.urutan)); x.j += b.jumlah; gb.set(String(b.nama), x); }
  const hariIni = new Date().toISOString().slice(0, 10);
  const harian: Json[] = [];
  for (let d = m0; d != null && m1 != null && d < m1 && d <= hariIni; d = tambahHari(d, 1)) {
    const xs = trx.filter((t) => tgl(t.tgl) === d);
    harian.push({ tanggal: `${d}T00:00:00`, penjualan: xs.reduce((s, t) => s + Number(t.subtotal), 0), diskon: xs.reduce((s, t) => s + Number(t.diskon), 0), transaksi: xs.length,
      pembelian: kir.filter((x) => x.tgl === d).reduce((s, x) => s + x.total, 0) + hpp.filter((x) => x.tgl === d).reduce((s, x) => s + x.jumlah, 0),
      biaya: beban.filter((x) => x.tgl === d).reduce((s, x) => s + x.jumlah, 0), kas_keluar: bia.filter((x) => x.tgl === d && x.sumber === "laci").reduce((s, x) => s + x.jumlah, 0) });
  }
  return {
    jumlah_transaksi: trx.length, pendapatan: Object.fromEntries(pend), diskon: trx.reduce((s, t) => s + Number(t.diskon), 0), pembelian: sumKir + sumHpp,
    pembelian_rincian: { kiriman_gudang: sumKir, ...Object.fromEntries(rinciHpp) }, opname: op ? { tanggal: op.tanggal, nilai: num(op.total_nilai) } : null,
    jumlah_kiriman: kir.length, persediaan_akhir_sistem: Number(nilai),
    beban: [...gb].sort((x, y) => x[1].u - y[1].u).map(([nama, x]) => ({ nama, jumlah: x.j })), harian,
  };
}
