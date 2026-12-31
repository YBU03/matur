// M4b: port Catatan Harian — rekap_harian, rincian_harian, sesi_catatan_harian (rekonsiliasi_internal.daftar_sesi),
// riwayat_perbaikan_harian, koreksi_biaya_final (+ koreksi_internal.geser_kas).
import { aturanTutupBuku, awalBulan, awalOp, bulanDepan, GalatRpc, q, satu, tambahHari, tglOp, tglOpSql, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, keJsonPg, waktuPgJson } from "./umum";
import { kasRingkas } from "./kas";
import { sidikTransaksi, statusVerifikasi, tanggalSesi } from "./rekonsiliasi";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
const num = (v: unknown) => (v == null ? null : Number(v));
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const utc = (v: unknown) => new Date(String(v).replace(" ", "T") + "Z");
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const kiri = (s: string, n: number) => [...s].slice(0, n).join("");
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
/** round() numeric PostgreSQL: setengah menjauhi nol */
const bulat = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
const PLATFORM = ["gofood", "grabfood", "shopeefood", "tiktok", "ruma_app"];
const AWAL_RINCI = "2026-11-05";

/** rekap_harian(p_outlet, p_periode, p_mode) */
export async function rekapHarian(k: Konteks, a: { p_outlet: string | null; p_periode: string | null; p_mode?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode;
  if (k.uid == null || !(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (a.p_periode == null || mode == null) return [];
  const aturan = await aturanTutupBuku(k);
  const m0 = awalBulan(a.p_periode), m1 = bulanDepan(m0);
  const hariIni = tglOp(new Date(), aturan);
  const trx = await q(k, `SELECT t.id, CAST(t.kanal AS CHAR) kanal, t.subtotal, t.total, t.diskon, ${tglOpSql("t.created_at", aturan)} tgl FROM transaksi t
    WHERE t.outlet_id = ? AND t.mode = ? AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ?`, [a.p_outlet, mode, awalOp(m0, aturan), awalOp(m1, aturan)]);
  const ids = trx.map((t) => String(t.id));
  const bayar = ids.length ? await q(k, "SELECT transaksi_id, CAST(metode AS CHAR) metode, nominal FROM pembayaran WHERE transaksi_id IN (?)", [ids]) : [];
  const perT = new Map<string, Json[]>();
  for (const b of bayar) perT.set(String(b.transaksi_id), [...(perT.get(String(b.transaksi_id)) ?? []), b]);
  type Kol = { id: string; tgl: string; kanal: string; metode: string | null; kol: string; nilai: number; janggal: boolean };
  const kolom: Kol[] = [];
  for (const t of trx) {
    const d = tgl(t.tgl), kanal = String(t.kanal);
    const bs = perT.get(String(t.id)) ?? [null];
    const totalBayar = (perT.get(String(t.id)) ?? []).reduce((s, b) => s + Number(b.nominal), 0);
    for (const b of bs) {
      const metode = b ? String(b.metode) : null, nominal = b ? Number(b.nominal) : null;
      let kol: string, nilai: number;
      if (d >= AWAL_RINCI) {
        kol = metode == null ? (kanal === "langsung" || kanal === "tumbler" ? "tunai" : kanal) : PLATFORM.includes(metode) ? metode : metode === "tunai" ? "tunai" : "non_tunai";
        nilai = nominal ?? Number(t.total);
      } else {
        kol = kanal !== "langsung" ? kanal : metode == null || metode === "tunai" ? "tunai" : "non_tunai";
        nilai = metode == null || totalBayar === 0 ? Number(t.subtotal) : bulat((Number(t.subtotal) * nominal!) / totalBayar);
      }
      const janggal = metode == null ? false : kanal === "langsung" ? PLATFORM.includes(metode) : PLATFORM.includes(kanal) ? metode !== kanal : false;
      kolom.push({ id: String(t.id), tgl: d, kanal, metode, kol, nilai, janggal });
    }
  }
  const shift = new Map<string, { setoran: number | null; seharusnya: number | null; selisih: number | null; n: number }>();
  for (const s of await q(k, "SELECT id, setoran, seharusnya, selisih FROM sesi_kas s WHERE s.outlet_id = ? AND s.mode = ? AND s.ditutup_at IS NOT NULL", [a.p_outlet, mode])) {
    const d = await tanggalSesi(k, String(s.id));
    if (d == null || d < m0 || d >= m1) continue;
    const x = shift.get(d) ?? { setoran: null, seharusnya: null, selisih: null, n: 0 };
    const tambah = (p: number | null, v: unknown) => (v == null ? p : (p ?? 0) + Number(v));
    x.setoran = tambah(x.setoran, s.setoran); x.seharusnya = tambah(x.seharusnya, s.seharusnya); x.selisih = tambah(x.selisih, s.selisih); x.n++;
    shift.set(d, x);
  }
  const hasil: Json[] = [];
  for (let d = m0; d < m1 && d <= hariIni; d = tambahHari(d, 1)) {
    const ks = kolom.filter((x) => x.tgl === d);
    const jum = (kol: string) => ks.filter((x) => x.kol === kol).reduce((s, x) => s + x.nilai, 0);
    const tx = trx.filter((t) => tgl(t.tgl) === d);
    let janggal = 0;
    for (const t of tx) if (ks.some((x) => x.id === String(t.id) && x.janggal) && (await statusVerifikasi(k, String(t.id))) == null) janggal++;
    const diskon = tx.reduce((s, t) => s + Number(t.diskon), 0);
    const tb = ks.filter((x) => x.kanal === "tumbler");
    const sh = shift.get(d);
    hasil.push({
      tanggal: d, transaksi: tx.length, janggal, tunai: jum("tunai"), non_tunai: jum("non_tunai"), gofood: jum("gofood"), grabfood: jum("grabfood"), shopeefood: jum("shopeefood"),
      tiktok: jum("tiktok"), ruma_app: jum("ruma_app"), tumbler: jum("tumbler"), tumbler_n: new Set(tb.map((x) => x.id)).size, tumbler_nilai: tb.reduce((s, x) => s + x.nilai, 0),
      tumbler_tunai: tb.filter((x) => x.metode == null || x.metode === "tunai").reduce((s, x) => s + x.nilai, 0),
      tumbler_nontunai: tb.filter((x) => x.metode != null && x.metode !== "tunai").reduce((s, x) => s + x.nilai, 0),
      rincian_metode: d >= AWAL_RINCI, diskon: d >= AWAL_RINCI ? 0 : diskon, diskon_info: diskon,
      setoran: sh?.setoran ?? null, seharusnya: sh?.seharusnya ?? null, selisih: sh?.selisih ?? null, shift: sh?.n ?? 0,
    });
  }
  return hasil;
}

/** rincian_harian(p_outlet, p_tanggal, p_mode) */
export async function rincianHarian(k: Konteks, a: { p_outlet: string | null; p_tanggal: string | null; p_mode?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode;
  if (!(await bolehOutlet(k, a.p_outlet))) return [];
  if (a.p_tanggal == null || mode == null) return [];
  const aturan = await aturanTutupBuku(k);
  const tx = await q(k, `SELECT t.*, sk.nama_kasir FROM transaksi t LEFT JOIN sesi_kas sk ON sk.id = t.sesi_kas_id
    WHERE t.outlet_id = ? AND t.mode = ? AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ?`, [a.p_outlet, mode, awalOp(a.p_tanggal, aturan), awalOp(tambahHari(a.p_tanggal, 1), aturan)]);
  const hasil: Json[] = [];
  for (const t of tx) {
    const id = String(t.id);
    const bayar = (await q(k, "SELECT CAST(metode AS CHAR) metode, nominal FROM pembayaran p WHERE p.transaksi_id = ?", [id])).map((p) => ({ metode: p.metode, nominal: num(p.nominal) }));
    const it = await q(k, "SELECT m.nama, i.qty FROM item_transaksi i JOIN menu m ON m.id = i.menu_id WHERE i.transaksi_id = ?", [id]);
    hasil.push({ sidik: await sidikTransaksi(k, id), verifikasi: await statusVerifikasi(k, id), id, nomor: num(t.nomor), waktu: waktu(t.created_at), kanal: t.kanal,
      subtotal: num(t.subtotal), diskon: num(t.diskon), total: num(t.total), kasir: t.nama_kasir ?? "-", bayar,
      items: it.length ? it.map((x) => (x.nama == null || x.qty == null ? null : `${x.nama} x${Number(x.qty)}`)).filter((x) => x != null).join(", ") || null : null });
  }
  return hasil.sort((x, y) => (String(x.waktu) < String(y.waktu) ? -1 : String(x.waktu) > String(y.waktu) ? 1 : 0));
}

/** sesi_catatan_harian(o, d, a, md) → rekonsiliasi_internal.daftar_sesi */
export async function sesiCatatanHarian(k: Konteks, a: { o: string | null; d: string | null; a: string | null; md?: string | null }) {
  const md = a.md === undefined ? "asli" : a.md;
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "finance", "spv"])) || !(await bolehOutlet(k, a.o))) throw new GalatRpc("Tidak diizinkan");
  const d = a.d, s2 = a.a;
  if (d == null || s2 == null || s2 <= d || (Date.parse(s2) - Date.parse(d)) / 864e5 > 366) throw new GalatRpc("Periode tidak valid");
  const aturan = await aturanTutupBuku(k);
  const hariIni = tglOp(new Date(), aturan);
  const hasil: Json[] = [];
  for (const s of await q(k, "SELECT * FROM sesi_kas s WHERE s.outlet_id = ? AND s.mode = ? ORDER BY s.dibuka_at", [a.o, md])) {
    const sid = String(s.id);
    const tc = await tanggalSesi(k, sid);
    const trxTgl = (await q(k, "SELECT created_at FROM transaksi WHERE sesi_kas_id = ? AND status NOT IN ('draft', 'dihapus')", [sid])).map((t) => tglOp(utc(t.created_at), aturan));
    const biayaTgl = (await q(k, "SELECT CAST(tanggal AS CHAR) t FROM biaya_outlet WHERE sesi_kas_id = ? AND deleted_at IS NULL", [sid])).map((b) => String(b.t));
    const dasar = [tc, ...(s.ditutup_at == null ? [hariIni] : []), ...trxTgl];
    const unik = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => x != null))].sort();
    const hari = unik([...dasar, ...biayaTgl]);
    if (!hari.some((t) => t >= d && t < s2)) continue;
    const valid = unik(dasar);
    hasil.push({ ...keJsonPg("sesi_kas", s), tanggal_catatan: tc, tanggal_terkait: hari.length ? hari : null, tanggal_valid: valid.length ? valid : null, hitung: await kasRingkas(k, sid) });
  }
  return hasil;
}

/** to_char(x, 'FM999G999G999') dengan lokal en_US */
function toCharFm9(v: number): string {
  const neg = v < 0, a = Math.abs(Math.round(v));
  if (a > 999999999) return (neg ? "-" : "") + "###,###,###";
  return (neg ? "-" : "") + a.toLocaleString("en-US");
}

/** riwayat_perbaikan_harian(p_outlet, p_awal, p_akhir) */
export async function riwayatPerbaikanHarian(k: Konteks, a: { p_outlet: string | null; p_awal: string | null; p_akhir: string | null }) {
  if (!(await bolehOutlet(k, a.p_outlet))) return [];
  const aw = a.p_awal, ak = a.p_akhir;
  if (aw == null || ak == null) return [];
  const aturan = await aturanTutupBuku(k);
  const r: Json[] = [];
  const nama = async (id: unknown) => (id == null ? null : (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [id]))?.nama ?? null);
  for (const l of await q(k, `SELECT l.*, t.nomor, ${tglOpSql("t.created_at", aturan)} tt FROM log_aktivitas l JOIN transaksi t ON l.entitas = 'transaksi' AND CAST(t.id AS BINARY) = CAST(l.entitas_id AS BINARY)
      WHERE t.outlet_id = ? AND l.aksi IN ('koreksi_transaksi','hapus_transaksi','pulihkan_transaksi','void_pos','koreksi_data_akunting')`, [a.p_outlet])) {
    const d = tgl(l.tt);
    if (d < aw || d > ak) continue;
    r.push({ waktu: waktu(l.waktu), siapa: (await nama(l.pengguna_id)) ?? "Sistem", jenis: l.aksi, tanggal: d, judul: `Transaksi #${l.nomor}`, lama: jsonCol(l.nilai_lama) ?? null, baru: jsonCol(l.nilai_baru) ?? null });
  }
  const logB = await q(k, "SELECT * FROM log_aktivitas l WHERE l.entitas = 'biaya_outlet' AND l.aksi IN ('update','koreksi_biaya_final','hapus_biaya_final')");
  const ambil = (j: unknown, kk: string) => { const o = jsonCol(j) as Json | null; const v = o && typeof o === "object" ? o[kk] : undefined; return v == null ? null : typeof v === "string" ? v : JSON.stringify(v); };
  for (const l of logB) {
    if ((ambil(l.nilai_baru, "outlet_id") ?? ambil(l.nilai_lama, "outlet_id")) !== a.p_outlet) continue;
    if (l.aksi === "update" && logB.some((x) => x.entitas_id === l.entitas_id && ["koreksi_biaya_final", "hapus_biaya_final"].includes(String(x.aksi)) && String(x.waktu) === String(l.waktu))) continue;
    const t = ambil(l.nilai_baru, "tanggal") ?? ambil(l.nilai_lama, "tanggal");
    if (t == null || t.slice(0, 10) < aw || t.slice(0, 10) > ak) continue;
    r.push({ waktu: waktu(l.waktu), siapa: (await nama(l.pengguna_id)) ?? "Sistem", jenis: l.aksi, tanggal: t,
      judul: `Pengeluaran ${ambil(l.nilai_baru, "keterangan") ?? ambil(l.nilai_lama, "keterangan") ?? ""}`, lama: jsonCol(l.nilai_lama) ?? null, baru: jsonCol(l.nilai_baru) ?? null });
  }
  for (const m of await q(k, "SELECT * FROM penjualan_manual m WHERE m.outlet_id = ? AND m.mode = 'asli' AND m.tanggal BETWEEN ? AND ?", [a.p_outlet, aw, ak])) {
    r.push({ waktu: waktu(m.deleted_at ?? m.updated_at ?? m.created_at), siapa: m.nama_pembuat ?? "-",
      jenis: m.deleted_at != null ? "hapus_manual" : m.jenis === "platform" ? "input_platform" : "koreksi_manual", tanggal: tgl(m.tanggal),
      judul: m.kanal == null || m.jumlah == null ? null : `${m.kanal} ${toCharFm9(Number(m.jumlah))}`, lama: null, baru: { kanal: m.kanal, jumlah: num(m.jumlah), keterangan: m.keterangan ?? null } });
  }
  return r.sort((x, y) => (String(x.waktu) < String(y.waktu) ? 1 : String(x.waktu) > String(y.waktu) ? -1 : 0));
}

/** koreksi_internal.geser_kas(p_sesi, p_delta) */
async function geserKas(k: Konteks, sesi: string, delta: number) {
  if (delta === 0) return;
  await ubah(k, "sesi_kas", "id = ? AND ditutup_at IS NOT NULL", [sesi], (l) => ({
    seharusnya: Number(l.seharusnya ?? 0) + delta, kas_seharusnya: Number(l.kas_seharusnya ?? 0) + delta, selisih: Number(l.setoran ?? 0) - (Number(l.seharusnya ?? 0) + delta),
  }));
}

/** koreksi_biaya_final(p_id, p_kategori, p_keterangan, p_jumlah, p_sumber, p_hapus, p_alasan) */
export async function koreksiBiayaFinal(k: Konteks, a: { p_id: string | null; p_kategori: string | null; p_keterangan: string | null; p_jumlah: number | null; p_sumber: string | null; p_hapus: boolean | null; p_alasan: string | null }) {
  const b = await satu(k, "SELECT * FROM biaya_outlet WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  const akunting = await punyaPeran(k, ["owner", "admin_pusat", "finance"]);
  const sumber = a.p_sumber == null || a.p_sumber === "" ? "laci" : a.p_sumber;
  const ket0 = kiri(trimPg(a.p_keterangan ?? ""), 200), ket = ket0 === "" ? null : ket0;
  const als0 = kiri(trimPg(a.p_alasan ?? ""), 300), als = als0 === "" ? null : als0;
  const hapus = a.p_hapus ?? false;
  if (!b) throw new GalatRpc("Pengeluaran tidak ditemukan");
  if (!(await bolehOutlet(k, String(b.outlet_id)))) throw new GalatRpc("Tidak diizinkan");
  const jml = a.p_jumlah == null ? Number(b.jumlah) : Number(a.p_jumlah);
  if (!hapus && (jml <= 0 || jml > 1e12)) throw new GalatRpc("Nominal harus lebih dari 0");
  if (!["laci", "pusat"].includes(sumber)) throw new GalatRpc("Sumber tidak valid");
  if (!hapus && a.p_kategori == null) throw new GalatRpc("Pilih kategori");
  const s = b.sesi_kas_id != null ? await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [b.sesi_kas_id]) : null;
  const berat = hapus || jml !== Number(b.jumlah) || sumber !== b.sumber;
  if (berat && !akunting) throw new GalatRpc("Kas shift sudah final: nominal, sumber dana, atau hapus hanya oleh Akunting (Owner/Admin Pusat/Finance). Kategori & keterangan tetap bisa diubah.");
  if (berat && [...(als ?? "")].length < 3) throw new GalatRpc("PERLU_ALASAN: Tulis alasan perbaikan (min. 3 huruf)");
  if (sumber === "laci" && b.sumber === "pusat" && b.sesi_kas_id == null) throw new GalatRpc("Pengeluaran dibayar pusat tidak bisa dipindah ke laci kas yang sudah final");
  const laciLama = b.sumber === "laci" ? Number(b.jumlah) : 0;
  const laciBaru = hapus || sumber !== "laci" ? 0 : jml;
  // matur.biaya_final = 1 → tempel_sesi_biaya & jaga_biaya_tutup dilewati; jaga_belanja tetap berlaku.
  const belanja = await satu(k, "SELECT 1 FROM belanja_bahan_outlet WHERE biaya_id = ?", [b.id]);
  if (belanja && (hapus || jml !== Number(b.jumlah) || a.p_kategori !== b.kategori_id))
    throw new GalatRpc("Pembelian terkait penerimaan: nominal, kategori, tanggal dan penghapusannya dilindungi. Gunakan koreksi terpisah agar riwayat stok tetap cocok.");
  k.biayaFinal = true;
  if (hapus) await ubah(k, "biaya_outlet", "id = ?", [b.id], { deleted_at: kini() });
  else await ubah(k, "biaya_outlet", "id = ?", [b.id], { kategori_id: a.p_kategori, keterangan: ket, jumlah: jml, sumber, sesi_kas_id: sumber === "pusat" ? null : b.sesi_kas_id });
  if (s && s.ditutup_at != null && laciLama !== laciBaru) await geserKas(k, String(s.id), laciLama - laciBaru);
  await catatLog(k, hapus ? "hapus_biaya_final" : "koreksi_biaya_final", "biaya_outlet", String(b.id), keJsonPg("biaya_outlet", b),
    { outlet_id: b.outlet_id, tanggal: tgl(b.tanggal), kategori_id: a.p_kategori, keterangan: ket, jumlah: jml, sumber, hapus, alasan: als, geser_kas: laciLama - laciBaru });
  const selisih = Math.abs(laciLama - laciBaru);
  return { ok: (hapus ? "Pengeluaran dihapus" : "Perubahan tersimpan") +
    (laciLama !== laciBaru ? ` · kas seharusnya shift disesuaikan ${laciLama > laciBaru ? "+" : "−"}${selisih > 999999999999 ? "###.###.###.###" : selisih.toLocaleString("en-US").replace(/,/g, ".")}` : "") + "." };
}
