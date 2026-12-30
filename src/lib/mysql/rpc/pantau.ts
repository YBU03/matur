// M2 batch F: port pantau_pos, pantau_pos_periode, rekap_setoran (definisi produksi; hari operasional/tutup buku).
import { aturanTutupBuku, awalOp, GalatRpc, q, satu, tambahHari, tglOp, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { peranDiOutlet, urutNama } from "./umum";

type Json = Record<string, unknown>;
const utc = (v: unknown) => new Date(String(v).replace(" ", "T") + "Z");
const hariDari = (s: string) => Date.parse(`${s}T00:00:00Z`) / 864e5;

/** matur_internal.outlet_pantau() — outlet yang boleh dipantau (owner, marketing global, pemantau_pos). */
export async function outletPantau(k: Konteks): Promise<string[]> {
  if (!k.uid) return [];
  const rows = await q(k, `SELECT o.id FROM outlet o WHERE o.deleted_at IS NULL AND EXISTS (SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif'
    WHERE t.pengguna_id = ? AND (t.peran = 'owner' OR (t.peran = 'marketing' AND t.outlet_id IS NULL) OR (t.peran = 'pemantau_pos' AND (t.outlet_id IS NULL OR t.outlet_id = o.id))))`, [k.uid]);
  return rows.map((r) => r.id as string);
}

/** pantau_pos(p_outlet, p_dari, p_sampai) */
export async function pantauPos(k: Konteks, a: { p_outlet: string | null; p_dari: string | null; p_sampai: string | null }) {
  const izin = await outletPantau(k);
  if (!izin.length) throw new GalatRpc("Tidak diizinkan");
  if (a.p_outlet != null && !izin.includes(a.p_outlet)) throw new GalatRpc("Outlet tidak diizinkan");
  if (a.p_dari != null && a.p_sampai != null && (a.p_sampai < a.p_dari || hariDari(a.p_sampai) - hariDari(a.p_dari) > 400)) throw new GalatRpc("Rentang tanggal tidak valid (maks. 400 hari)");
  const tb = await aturanTutupBuku(k);
  const kosong = { kpi: { omzet: 0, trx: 0, impor_tanpa_rincian: 0, diskon: 0, void: 0 }, harian: [], kanal: [], jam: [], menu: [], outlet: [] };
  if (a.p_dari == null || a.p_sampai == null) return kosong;
  const semua = await q(k, `SELECT tr.id, tr.outlet_id, tr.status, tr.total, tr.diskon, tr.kanal, tr.sumber_penjualan, tr.created_at, o.nama outlet_nama
    FROM transaksi tr JOIN outlet o ON o.id = tr.outlet_id
    WHERE tr.mode = 'asli' AND tr.outlet_id IN (?) AND (? IS NULL OR tr.outlet_id = ?) AND o.tampil_dashboard_pos
      AND tr.created_at >= ? AND tr.created_at < ?`, [izin, a.p_outlet, a.p_outlet, awalOp(a.p_dari, tb), awalOp(tambahHari(a.p_sampai, 1), tb)]);
  const t = semua.filter((x) => x.status === "lunas");
  const sum = (xs: Json[], f: (x: Json) => number) => xs.reduce((s, x) => s + f(x), 0);
  // lokal = waktu WIB tanpa zona; tanggal/dow memakai lokal - jam_tutup_buku (tanpa batas tutup_buku_mulai)
  const lokal = (x: Json) => new Date(utc(x.created_at).getTime() + 7 * 36e5);
  const geser = (x: Json) => new Date(lokal(x).getTime() - tb.jam * 36e5);
  const grup = <K extends string>(xs: Json[], kunci: (x: Json) => K) => { const m = new Map<K, Json[]>(); for (const x of xs) { const kk = kunci(x); m.set(kk, [...(m.get(kk) ?? []), x]); } return m; };
  const harian = [...grup(t, (x) => `${geser(x).toISOString().slice(0, 10)}|${x.outlet_id}`)].map(([kk, xs]) => ({ tgl: kk.split("|")[0], outlet_id: kk.split("|")[1], omzet: sum(xs, (x) => Number(x.total)), trx: xs.length }))
    .sort((p, r) => (p.tgl < r.tgl ? -1 : p.tgl > r.tgl ? 1 : 0));
  const kanal = [...grup(t, (x) => String(x.kanal))].map(([kk, xs]) => ({ kanal: kk, omzet: sum(xs, (x) => Number(x.total)), trx: xs.length })).sort((p, r) => r.omzet - p.omzet);
  const jam = [...grup(t, (x) => `${geser(x).getUTCDay() || 7}|${lokal(x).getUTCHours()}`)].map(([kk, xs]) => ({ dow: Number(kk.split("|")[0]), jam: Number(kk.split("|")[1]), trx: xs.length, omzet: sum(xs, (x) => Number(x.total)) }));
  let menu: Json[] = [];
  if (t.length) {
    const rows = await q(k, `SELECT m.id, m.nama, SUM(i.qty) qty, SUM(i.qty * i.harga) omzet FROM item_transaksi i JOIN menu m ON m.id = i.menu_id WHERE i.transaksi_id IN (?) GROUP BY m.id, m.nama`, [t.map((x) => x.id)]);
    menu = rows.map((r) => ({ nama: r.nama, qty: Number(r.qty), omzet: Number(r.omzet) })).sort((p, r) => (r.qty as number) - (p.qty as number) || (r.omzet as number) - (p.omzet as number));
  }
  const outlet = [...grup(t, (x) => `${x.outlet_id}|${x.outlet_nama}`)].map(([kk, xs]) => ({ outlet_id: kk.slice(0, kk.indexOf("|")), nama: kk.slice(kk.indexOf("|") + 1), omzet: sum(xs, (x) => Number(x.total)), trx: xs.length }))
    .sort((p, r) => r.omzet - p.omzet);
  return {
    kpi: { omzet: sum(t, (x) => Number(x.total)), trx: t.length, impor_tanpa_rincian: t.filter((x) => x.sumber_penjualan != null).length, diskon: sum(t, (x) => Number(x.diskon)), void: semua.filter((x) => x.status === "void").length },
    harian, kanal, jam, menu, outlet,
  };
}

/** pantau_pos_periode(p_outlet) — ringkasan 6 periode + pembanding periode sebelumnya. */
export async function pantauPosPeriode(k: Konteks, a: { p_outlet: string | null }) {
  const tb = await aturanTutupBuku(k);
  const t = tglOp(new Date(), tb);
  const izin = await outletPantau(k);
  if (!izin.length) throw new GalatRpc("Tidak diizinkan");
  if (a.p_outlet != null && !izin.includes(a.p_outlet)) throw new GalatRpc("Outlet tidak diizinkan");
  const terlihatRows = (await q(k, "SELECT id, nama, jam_operasional FROM outlet WHERE tampil_dashboard_pos AND id IN (?)", [izin])).sort((x, y) => urutNama(x.nama, y.nama));
  const daftar = terlihatRows.map((o) => ({ id: o.id, nama: o.nama, jam_operasional: o.jam_operasional ?? null }));
  const terlihat = terlihatRows.map((o) => o.id as string);
  const awalBln = `${t.slice(0, 7)}-01`;
  const geserBulan = (tgl: string, b: number) => { const d = new Date(`${tgl}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + b); return d.toISOString().slice(0, 10); };
  const periode = [
    [1, "hari", "Hari ini", t, t, tambahHari(t, -1), tambahHari(t, -1)],
    [2, "kemarin", "Kemarin", tambahHari(t, -1), tambahHari(t, -1), tambahHari(t, -2), tambahHari(t, -2)],
    [3, "3", "3 hari terakhir", tambahHari(t, -2), t, tambahHari(t, -5), tambahHari(t, -3)],
    [4, "7", "7 hari terakhir", tambahHari(t, -6), t, tambahHari(t, -13), tambahHari(t, -7)],
    [5, "bulan_lalu", "Bulan lalu", geserBulan(awalBln, -1), tambahHari(awalBln, -1), geserBulan(awalBln, -2), tambahHari(geserBulan(awalBln, -1), -1)],
    [6, "90", "3 bulan terakhir", tambahHari(t, -89), t, tambahHari(t, -179), tambahHari(t, -90)],
  ] as const;
  const minimum = periode.flatMap((p) => [p[3], p[5]]).sort()[0];
  const harian = new Map<string, { omzet: number; trx: number }>();
  if (terlihat.length) {
    const rows = await q(k, `SELECT created_at, total FROM transaksi WHERE status = 'lunas' AND mode = 'asli' AND outlet_id IN (?) AND (? IS NULL OR outlet_id = ?) AND created_at >= ? AND created_at < ?`,
      [terlihat, a.p_outlet, a.p_outlet, awalOp(minimum, tb), awalOp(tambahHari(t, 1), tb)]);
    for (const r of rows) { const d = tglOp(utc(r.created_at), tb); const h = harian.get(d) ?? { omzet: 0, trx: 0 }; h.omzet += Number(r.total); h.trx += 1; harian.set(d, h); }
  }
  const jml = (dari: string, sampai: string) => { let omzet = 0, trx = 0; for (const [d, h] of harian) if (d >= dari && d <= sampai) { omzet += h.omzet; trx += h.trx; } return { omzet, trx }; };
  const per = periode.map(([, kode, label, dari, sampai, pd, ps]) => { const s = jml(dari, sampai), p = jml(pd, ps); return { kode, label, dari, sampai, omzet: s.omzet, trx: s.trx, prev_omzet: p.omzet, prev_trx: p.trx }; });
  return { hari_ini: t, outlet: daftar, periode: per };
}

/** operasional_boleh(o, jenis) */
export async function operasionalBoleh(k: Konteks, o: string | null, jenis: string) {
  if (!k.uid) return false;
  const pusat = jenis === "kiriman" ? ["owner", "admin_pusat", "admin_gudang", "finance"] : ["owner", "admin_pusat", "finance"];
  return (await punyaPeran(k, pusat)) || (o != null && (await peranDiOutlet(k, o, ["kasir", "barista", "spv"])));
}

/** rekap_setoran(p_outlet, p_dari, p_sampai) — setoran harian per hari operasional. */
export async function rekapSetoran(k: Konteks, a: { p_outlet: string | null; p_dari: string | null; p_sampai: string | null }) {
  if (!(await operasionalBoleh(k, a.p_outlet, "setoran"))) throw new GalatRpc("Tidak diizinkan");
  if (a.p_dari == null || a.p_sampai == null || a.p_sampai < a.p_dari || hariDari(a.p_sampai) - hariDari(a.p_dari) > 92) throw new GalatRpc("Rentang maksimal 93 hari");
  const tb = await aturanTutupBuku(k);
  const pos = new Map<string, { tunai: number | null; qris: number | null; non: number | null }>();
  const tambah = (v: number | null, x: number) => (v ?? 0) + x;
  for (const r of await q(k, `SELECT t.created_at, p.metode, p.nominal FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id
      WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ?`, [a.p_outlet, awalOp(a.p_dari, tb), awalOp(tambahHari(a.p_sampai, 1), tb)])) {
    const d = tglOp(utc(r.created_at), tb), h = pos.get(d) ?? { tunai: null, qris: null, non: null }, n = Number(r.nominal);
    if (r.metode === "tunai") h.tunai = tambah(h.tunai, n); else if (r.metode === "qris") h.qris = tambah(h.qris, n); else h.non = tambah(h.non, n);
    pos.set(d, h);
  }
  const biaya = new Map<string, { laci: number; pusat: number }>();
  for (const b of await q(k, `SELECT CAST(tanggal AS CHAR) tanggal, created_at, jumlah, sumber, sesi_kas_id FROM biaya_outlet WHERE outlet_id = ? AND mode = 'asli' AND deleted_at IS NULL AND tanggal BETWEEN ? AND ?`,
    [a.p_outlet, tambahHari(a.p_dari, -7), tambahHari(a.p_sampai, 7)])) {
    let d = String(b.tanggal);
    if (b.sumber === "laci" && b.sesi_kas_id != null) { const op = tglOp(utc(b.created_at), tb); if (op > d) d = op; }
    if (d < a.p_dari || d > a.p_sampai) continue;
    const h = biaya.get(d) ?? { laci: 0, pusat: 0 };
    if (b.sumber === "laci") h.laci += Number(b.jumlah); else if (b.sumber === "pusat") h.pusat += Number(b.jumlah);
    biaya.set(d, h);
  }
  const setor = new Map<string, { ok: number; tunggu: number }>();
  for (const s of await q(k, `SELECT CAST(a.tanggal AS CHAR) tanggal, a.jumlah, s.status FROM alokasi_setoran a JOIN setoran_omzet s ON s.id = a.setoran_id WHERE s.outlet_id = ? AND a.tanggal BETWEEN ? AND ?`, [a.p_outlet, a.p_dari, a.p_sampai])) {
    const h = setor.get(String(s.tanggal)) ?? { ok: 0, tunggu: 0 };
    if (s.status === "disetujui") h.ok += Number(s.jumlah); else if (s.status === "menunggu") h.tunggu += Number(s.jumlah);
    setor.set(String(s.tanggal), h);
  }
  const out: Json[] = [];
  for (let d = a.p_dari; d <= a.p_sampai; d = tambahHari(d, 1)) {
    const p = pos.get(d), b = biaya.get(d), s = setor.get(d);
    const r = await satu(k, "SELECT modal_ditahan, koreksi, alasan FROM rekonsiliasi_kas_harian WHERE outlet_id = ? AND tanggal = ?", [a.p_outlet, d]);
    const tunai = p?.tunai ?? 0, laci = b?.laci ?? 0, modal = Number(r?.modal_ditahan ?? 0), kor = Number(r?.koreksi ?? 0), ok = s?.ok ?? 0, tunggu = s?.tunggu ?? 0;
    out.push({ tanggal: d, tunai, qris: p?.qris ?? 0, non_tunai: p?.non ?? 0, pengeluaran_laci: laci, pengeluaran_pusat: b?.pusat ?? 0, modal_ditahan: modal, koreksi: kor, alasan: r?.alasan ?? null,
      seharusnya: tunai - laci - modal + kor, disetujui: ok, menunggu: tunggu, sisa: tunai - laci - modal + kor - ok - tunggu });
  }
  return out;
}
