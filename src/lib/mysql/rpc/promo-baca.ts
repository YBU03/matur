// M2 batch M: promo (promo_internal) — hak akses, slot jam, sisa kuota, dan RPC baca:
// daftar_promo, laporan_promo, laporan_subsidi, promo_mitra, performa_promo, katalog_promo_marketing.
import { GalatRpc, aturanTutupBuku, q, satu, tglOp, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { keJsonPg, peranDiOutlet, urutNama, waktuPgJson } from "./umum";
import { elemen } from "./cast-pg";

type Json = Record<string, unknown>;
export type Promo = Json & { id: string; kuota: number | null; per_menu: boolean; bersama: boolean; aturan: unknown; outlet_ids: string[]; hari: number[]; slot: unknown };
const ts = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const nn = (v: unknown) => (v == null ? null : Number(v));
const js = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const OJOL = ["gofood", "grabfood", "shopeefood", "tiktok"];
/** jsonb ->> : string apa adanya, selain itu teks JSON. */
const tks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
/** ORDER BY teks (collation en_US), NULL di akhir. */
const urutTeks = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : urutNama(a, b));
const isodow = (tgl: string) => { const d = new Date(`${tgl}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
const tambah = (tgl: string, h: number) => new Date(Date.parse(`${tgl}T00:00:00Z`) + h * 864e5).toISOString().slice(0, 10);
const selisihHari = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 864e5);

export const muatPromo = (r: Json) => keJsonPg("promo_internal__promo", r) as Promo;

// ---------------- hak akses ----------------
const aktif = async (k: Konteks) => !!k.uid && !!(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid]));
/** promo_internal.pusat() */
export async function pusat(k: Konteks) {
  return (await aktif(k)) && ((await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "hrd"]))
    || !!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran = 'marketing' AND outlet_id IS NULL", [k.uid])));
}
/** promo_internal.kelola(o) */
export async function kelola(k: Konteks, o: string | null) {
  return (await pusat(k)) || ((await aktif(k)) && o != null && (await peranDiOutlet(k, o, ["spv"])));
}
/** promo_internal.akses(o) */
export async function akses(k: Konteks, o: string | null) {
  return (await kelola(k, o)) || ((await aktif(k)) && ((await punyaPeran(k, ["finance"])) || (o != null && (await peranDiOutlet(k, o, ["kasir", "barista"])))));
}
/** promo_internal.akunting() */
export const akunting = async (k: Konteks) => (await aktif(k)) && (await punyaPeran(k, ["owner", "admin_pusat", "finance"]));

// ---------------- slot jam & kuota ----------------
const detik = (s: string) => { const [h, m, d = "0"] = s.split(":"); return Number(h) * 3600 + Number(m) * 60 + Number(d); };
/** promo_internal.akhir_slot(x, t): akhir slot jam yang sedang berjalan (WIB) atau null. */
export function akhirSlot(x: Promo, t: Date): Date | null {
  const lokal = new Date(t.getTime() + 7 * 36e5);
  const d = lokal.toISOString().slice(0, 10);
  const tm = lokal.getUTCHours() * 3600 + lokal.getUTCMinutes() * 60 + lokal.getUTCSeconds() + lokal.getUTCMilliseconds() / 1000;
  const sl = Array.isArray(x.slot) && x.slot.length > 0 ? (x.slot as Json[]) : [{ mulai: x.jam_mulai, selesai: x.jam_selesai }];
  const hr = x.hari?.length ? x.hari : [1, 2, 3, 4, 5, 6, 7];
  const dalam = (tgl: string) => tgl >= String(x.mulai) && tgl <= String(x.selesai) && hr.includes(isodow(tgl));
  const jam = (tgl: string, e: string) => new Date(Date.parse(`${tgl}T${e.length === 5 ? `${e}:00` : e}+07:00`));
  let hasil: Date | null = null;
  const maks = (v: Date) => { if (!hasil || v > hasil) hasil = v; };
  for (const s of sl) {
    const ms = String(s.mulai), es = String(s.selesai), m = detik(ms), e = detik(es);
    if (e > m) { if (tm >= m && tm <= e && dalam(d)) maks(jam(d, es)); }
    else {
      if (tm >= m && dalam(d)) maks(jam(tambah(d, 1), es));
      if (tm <= e && dalam(tambah(d, -1))) maks(jam(d, es));
    }
  }
  return hasil;
}
const jumlahRincian = (r: unknown) => { const o = (js(r) ?? {}) as Json; const v = Object.values(o); return v.length ? v.reduce<number>((a, b) => a + Number(tks(b)), 0) : null; };
async function terpakai(k: Konteks, x: Promo, o: string | null, d: string, kunci: string, abaikan: string | null = null) {
  const rows = await q(k, `SELECT rincian FROM promo_internal__pesanan WHERE promo_id = ? AND tanggal = ? AND (? OR outlet_id <=> ?) AND (? IS NULL OR id <> ?)
    AND (status = 'pakai' OR (status = 'pesan' AND sampai_at > UTC_TIMESTAMP(6)))`, [x.id, d, x.bersama, o, abaikan, abaikan]);
  return rows.reduce((a, r) => a + (x.per_menu ? Number(tks((js(r.rincian) as Json)[kunci]) ?? 0) : jumlahRincian(r.rincian) ?? 0), 0);
}
/** promo_internal.sisa_kuota(x, o, d) */
export async function sisaKuota(k: Konteks, x: Promo, o: string | null, d: string) {
  if (x.kuota == null) return null;
  const kunci = [...new Set(elemen(x.aturan).map((a) => (x.per_menu ? tks((a as Json).menu_id) : "semua")))];
  const out: Json = {};
  for (const kk of kunci) out[kk as string] = Math.max(x.kuota - (await terpakai(k, x, o, d, kk as string)), 0);
  return out;
}
/** promo_internal.cek_kuota(x, o, d, qty, abaikan) — galat bila kuota tidak cukup; kembalikan sisa sesudah dipakai. */
export async function cekKuota(k: Konteks, x: Promo, o: string | null, d: string, qty: Json, abaikan: string | null) {
  if (x.kuota == null) return {};
  const minta: Json = x.per_menu ? qty : { semua: jumlahRincian(qty) };
  const hasil: Json = {};
  for (const [kk, v] of Object.entries(minta)) {
    const sisa = Math.max(x.kuota - (await terpakai(k, x, o, d, kk, abaikan)), 0);
    if (Number(tks(v)) > sisa) throw new GalatRpc(`Kuota promo tidak cukup (sisa ${sisa}). Kurangi jumlah atau pilih promo lain`);
    hasil[kk] = sisa - Number(tks(v));
  }
  return hasil;
}

const cekPeriode = (d: string | null, s: string | null, maks: number) => {
  if (d == null || s == null || s < d || selisihHari(s, d) > maks) throw new GalatRpc(`Pilih periode maksimal ${maks} hari`);
};

// ---------------- RPC baca ----------------
/** daftar_promo(o, manajemen) */
export async function daftarPromo(k: Konteks, a: { o: string | null; manajemen: boolean | null }) {
  const o = a.o, man = a.manajemen;
  if (man) { if (!((await kelola(k, o)) || ((await akses(k, o)) && (await punyaPeran(k, ["finance"]))))) throw new GalatRpc("Tidak diizinkan"); }
  else if (!(await akses(k, o))) throw new GalatRpc("Tidak diizinkan");
  const kini = new Date();
  const hari = tglOp(kini, await aturanTutupBuku(k));
  const out: Json[] = [];
  for (const row of await q(k, "SELECT * FROM promo_internal__promo ORDER BY diubah_at DESC")) {
    const r = muatPromo(row);
    if (!man && r.diarsipkan_at != null) continue;
    let ikut: boolean;
    if (man) ikut = (await pusat(k)) || (await punyaPeran(k, ["finance"])) || (!r.semua_outlet && r.outlet_ids.length === 1 && (await kelola(k, r.outlet_ids[0])));
    else ikut = !!r.aktif && (!!r.semua_outlet || (o != null && r.outlet_ids.includes(o))) && akhirSlot(r, kini) != null;
    if (!ikut) continue;
    const { diubah_oleh: _x, ...isi } = r;
    if (man) out.push(isi);
    else { const akhir = akhirSlot(r, kini); out.push({ ...isi, berakhir_at: akhir && waktuPgJson(akhir.toISOString().replace("T", " ").replace("Z", "")), sisa_kuota: await sisaKuota(k, r, o, hari) }); }
  }
  return out;
}

/** promo_internal.laporan(o, d, s) → laporan_promo */
export async function laporanPromo(k: Konteks, a: { o: string | null; d: string | null; s: string | null }) {
  cekPeriode(a.d, a.s, 366);
  if (!((await kelola(k, a.o)) || ((await akses(k, a.o)) && (await punyaPeran(k, ["finance"]))))) throw new GalatRpc("Tidak diizinkan");
  const semua = (await pusat(k)) || (await punyaPeran(k, ["finance"]));
  const out: Json[] = [];
  for (const r of await q(k, `SELECT r.*, t.nomor, t.created_at waktu, t.outlet_id t_outlet, t.subtotal t_subtotal, t.total, t.status t_status, ol.nama outlet
      FROM promo_internal__pesanan r JOIN transaksi t ON t.id = r.transaksi_id JOIN outlet ol ON ol.id = t.outlet_id
      WHERE r.tanggal BETWEEN ? AND ? AND (? IS NULL OR t.outlet_id = ?)`, [a.d, a.s, a.o, a.o])) {
    if (!(semua || (await kelola(k, r.t_outlet as string)))) continue;
    const snap = (js(r.snapshot) ?? {}) as Json;
    out.push({ id: r.transaksi_id, nomor: nn(r.nomor), waktu: ts(r.waktu), tanggal: String(r.tanggal), outlet: r.outlet, promo: tks(snap.nama), cakupan: tks(snap.cakupan) ?? "item",
      diskon: nn(r.diskon), subtotal: nn(r.t_subtotal), total: nn(r.total), status: r.t_status, qty: jumlahRincian(r.rincian) });
  }
  return out.sort((x, y) => (String(y.waktu) > String(x.waktu) ? 1 : String(y.waktu) < String(x.waktu) ? -1 : 0));
}

/** laporan_subsidi(o, d, s) */
export async function laporanSubsidi(k: Konteks, a: { o: string | null; d: string | null; s: string | null }) {
  if (!(await akunting(k))) throw new GalatRpc("Hanya Accounting/Pusat");
  cekPeriode(a.d, a.s, 366);
  const out: Json[] = [];
  for (const x of await q(k, `SELECT x.*, t.created_at waktu, t.nomor, t.status t_status, t.total t_total, ot.nama outlet FROM promo_internal__tagihan x JOIN transaksi t ON t.id = x.transaksi_id
      JOIN outlet ot ON ot.id = x.outlet_id WHERE x.tanggal BETWEEN ? AND ? AND (? IS NULL OR x.outlet_id = ?)`, [a.d, a.s, a.o, a.o])) {
    const items = await q(k, "SELECT nama, qty, harga FROM item_transaksi WHERE transaksi_id = ?", [x.transaksi_id]);
    const riwayat = await q(k, `SELECT a.waktu, a.aksi, a.nilai_lama, a.nilai_baru, u.nama pengguna FROM log_aktivitas a LEFT JOIN pengguna u ON u.id = a.pengguna_id
      WHERE a.entitas = 'subsidi' AND a.entitas_id = ? ORDER BY a.waktu DESC LIMIT 100`, [x.id]);
    const bayar = await q(k, "SELECT * FROM promo_internal__pelunasan WHERE tagihan_id = ? ORDER BY created_at DESC", [x.id]);
    const terbayar = bayar.filter((p) => p.batal_at == null).reduce((s, p) => s + Number(p.jumlah), 0);
    out.push({
      ...keJsonPg("promo_internal__tagihan", x), waktu: ts(x.waktu), nomor: nn(x.nomor), outlet: x.outlet, status_transaksi: x.t_status, pelanggan_bayar: nn(x.t_total),
      items: items.map((i) => ({ nama: i.nama, qty: nn(i.qty), harga: nn(i.harga) })),
      riwayat: riwayat.map((l) => ({ waktu: ts(l.waktu), aksi: l.aksi, nilai_lama: js(l.nilai_lama) ?? null, nilai_baru: js(l.nilai_baru) ?? null, pengguna: l.pengguna ?? null })),
      target: x.t_status === "lunas" ? nn(x.nominal) : 0, terbayar, pembayaran: bayar.map((p) => keJsonPg("promo_internal__pelunasan", p)),
    });
  }
  return out.sort((x, y) => (String(y.waktu) > String(x.waktu) ? 1 : String(y.waktu) < String(x.waktu) ? -1 : 0));
}

type Pakai = { tanggal: string; promo_id: string; promo: string; kuota: number; outlet: string; part: string; k: string; menu: string | null; waktu: string; urut: string; n: number };
/** Pemakaian kuota kumulatif per (promo, tanggal, outlet/bersama, menu) — sum() over (... order by created_at, id). */
async function kuotaKumulatif(k: Konteks, rows: Json[], labelOutlet: (x: Promo, r: Json) => string) {
  const baris: Pakai[] = [];
  for (const r of rows) {
    const x = muatPromo(JSON.parse(String(r.__promo)));
    const per: Record<string, number> = {};
    for (const [kk, v] of Object.entries((js(r.rincian) ?? {}) as Json)) { const kk2 = x.per_menu ? kk : "semua"; per[kk2] = (per[kk2] ?? 0) + Number(tks(v)); }
    for (const [kk, nq] of Object.entries(per)) {
      const m = x.per_menu ? ((await satu(k, "SELECT nama FROM menu WHERE id = ?", [kk]))?.nama as string | undefined) ?? "Menu" : null;
      baris.push({ tanggal: String(r.tanggal), promo_id: x.id, promo: String(x.nama), kuota: x.kuota!, outlet: labelOutlet(x, r), part: `${x.id}|${r.tanggal}|${x.bersama ? "" : r.outlet_id}|${kk}`, k: kk, menu: m, waktu: String(r.waktu), urut: `${r.waktu}|${r.transaksi_id}`, n: nq });
    }
  }
  const kum = new Map<Pakai, number>();
  const grup = new Map<string, Pakai[]>();
  for (const b of baris) grup.set(b.part, [...(grup.get(b.part) ?? []), b]);
  for (const g of grup.values()) {
    g.sort((a, b) => (a.urut < b.urut ? -1 : a.urut > b.urut ? 1 : 0));
    let s = 0;
    for (let i = 0; i < g.length; ) { let j = i, tambahN = 0; while (j < g.length && g[j].urut === g[i].urut) tambahN += g[j++].n; s += tambahN; for (let z = i; z < j; z++) kum.set(g[z], s); i = j; }
  }
  const hasil = new Map<string, Json>();
  for (const b of baris) {
    const kunci = JSON.stringify([b.tanggal, b.promo_id, b.promo, b.outlet, b.menu, b.kuota]);
    const c = kum.get(b)!;
    const h = hasil.get(kunci) ?? { tanggal: b.tanggal, promo_id: b.promo_id, promo: b.promo, outlet: b.outlet, menu: b.menu, kuota: b.kuota, terpakai: -Infinity, habis_at: null };
    h.terpakai = Math.max(Number(h.terpakai), c);
    if (c >= b.kuota && (h.habis_at == null || b.waktu < String(h.habis_at))) h.habis_at = b.waktu;
    hasil.set(kunci, h);
  }
  return [...hasil.values()].map((h): Json => ({ ...h, habis_at: ts(h.habis_at) }));
}

/** promo_mitra(o, d, s) — Campaign & Promo di portal Mitra. */
export async function promoMitra(k: Konteks, a: { o: string | null; d: string | null; s: string | null }) {
  const o = a.o;
  const hrIni = tglOp(new Date(), await aturanTutupBuku(k));
  if (o == null || !((await peranDiOutlet(k, o, ["mitra"])) || (await pusat(k)))) throw new GalatRpc("Tidak diizinkan");
  cekPeriode(a.d, a.s, 92);
  const kini = new Date();
  const promo: Json[] = [];
  const daftar = (await q(k, "SELECT * FROM promo_internal__promo WHERE aktif AND selesai >= ?", [tambah(hrIni, -60)])).map(muatPromo).filter((r) => r.semua_outlet || r.outlet_ids.includes(o));
  daftar.sort((x, y) => (String(y.mulai) > String(x.mulai) ? 1 : String(y.mulai) < String(x.mulai) ? -1 : urutNama(x.nama, y.nama)));
  for (const r of daftar) {
    const aturan: Json[] = [];
    for (const at of elemen(r.aturan) as Json[]) {
      const m = await satu(k, "SELECT nama, kemasan, harga_langsung, harga_ojol FROM menu WHERE id = ?", [at.menu_id]);
      aturan.push({ ...at, menu_nama: m?.nama ?? null, kemasan: m?.kemasan ?? null, harga_langsung: nn(m?.harga_langsung), harga_ojol: nn(m?.harga_ojol) });
    }
    const akhir = akhirSlot(r, kini);
    promo.push({ id: r.id, nama: r.nama, aktif: r.aktif, cakupan: r.cakupan ?? "item", nilai_voucher: r.nilai_voucher, minimum_belanja: r.minimum_belanja, batas_diskon: r.batas_diskon, dasar_minimum: r.dasar_minimum, kanal_ids: r.kanal_ids, mulai: r.mulai, selesai: r.selesai,
      jam_mulai: r.jam_mulai, jam_selesai: r.jam_selesai, slot: r.slot, hari: r.hari, semua_outlet: r.semua_outlet, outlet_ids: [], kuota: r.kuota, per_menu: r.per_menu, bersama: r.bersama,
      boleh_manual: r.boleh_manual, subsidi: r.subsidi, nama_subsidi: r.nama_subsidi, versi: r.versi, aturan,
      berakhir_at: akhir && waktuPgJson(akhir.toISOString().replace("T", " ").replace("Z", "")), sisa_kuota: await sisaKuota(k, r, o, hrIni) });
  }
  const lengkap: Json[] = [];
  for (const r of await q(k, `SELECT r.*, t.created_at waktu FROM promo_internal__pesanan r JOIN promo_internal__promo x ON x.id = r.promo_id AND x.kuota IS NOT NULL AND x.aktif
      JOIN transaksi t ON t.id = r.transaksi_id WHERE r.status = 'pakai' AND r.tanggal BETWEEN ? AND ? AND (x.bersama OR r.outlet_id = ?)`, [a.d, a.s, o])) {
    const mentah = (await satu(k, "SELECT * FROM promo_internal__promo WHERE id = ?", [r.promo_id]))!;
    const x = muatPromo(mentah);
    if (x.semua_outlet || x.outlet_ids.includes(o)) lengkap.push({ ...r, __promo: JSON.stringify(mentah) });
  }
  const kuota = (await kuotaKumulatif(k, lengkap, (x) => (x.bersama ? "Semua outlet (kuota bersama)" : "Outlet ini")))
    .sort((x, y) => (String(y.tanggal) > String(x.tanggal) ? 1 : String(y.tanggal) < String(x.tanggal) ? -1 : urutTeks(x.promo, y.promo) || urutTeks(x.menu, y.menu)));
  const grup = new Map<string, Json>();
  for (const r of await q(k, `SELECT r.tanggal, r.promo_id, r.snapshot, r.rincian, r.diskon FROM promo_internal__pesanan r JOIN transaksi t ON t.id = r.transaksi_id
      WHERE r.status = 'pakai' AND r.outlet_id = ? AND r.tanggal BETWEEN ? AND ? AND t.status = 'lunas'`, [o, a.d, a.s])) {
    const snap = (js(r.snapshot) ?? {}) as Json;
    const nama = tks(snap.nama);
    const kunci = JSON.stringify([String(r.tanggal), r.promo_id, nama]);
    const g = grup.get(kunci) ?? { tanggal: String(r.tanggal), promo_id: r.promo_id, promo: nama, transaksi: 0, item: null, potongan: 0, subsidi: false };
    const it = jumlahRincian(r.rincian);
    g.transaksi = Number(g.transaksi) + 1;
    if (it != null) g.item = (g.item == null ? 0 : Number(g.item)) + it;
    g.potongan = Number(g.potongan) + Number(r.diskon);
    g.subsidi = Boolean(g.subsidi) || ["true", "t"].includes(String(tks(snap.subsidi) ?? "false"));
    grup.set(kunci, g);
  }
  const pemakaian = [...grup.values()].sort((x, y) => (String(y.tanggal) > String(x.tanggal) ? 1 : String(y.tanggal) < String(x.tanggal) ? -1 : urutTeks(x.promo, y.promo)));
  return { hari_ini: hrIni, promo, kuota, pemakaian };
}

/** performa_promo(o, d, s) — transaksi promo + target kuota (konfigurasi saat ini). */
export async function performaPromo(k: Konteks, a: { o: string | null; d: string | null; s: string | null }) {
  if (!k.uid) throw new GalatRpc("Masuk terlebih dahulu");
  const report = await laporanPromo(k, a);
  const transaksi: Json[] = [];
  for (const v of report) {
    for (const r of await q(k, "SELECT * FROM promo_internal__pesanan WHERE transaksi_id = ?", [v.id])) {
      const ker = (js(r.keranjang) ?? {}) as Json, kat = (js(r.katalog) ?? {}) as Json, snap = (js(r.snapshot) ?? {}) as Json;
      const kanal = tks(ker.kanal);
      const items: Json[] = [];
      for (const it of (Array.isArray(ker.items) ? ker.items : []) as Json[]) {
        const vids = (it.varian_ids ?? []) as unknown[];
        const nama = (await satu(k, "SELECT nama FROM item_transaksi WHERE transaksi_id = ? AND menu_id = ? ORDER BY id LIMIT 1", [r.transaksi_id, tks(it.menu_id)]))?.nama ?? "Menu arsip";
        const hm = ((kat.menu as Json | undefined)?.[String(tks(it.menu_id))] as Json | undefined)?.[kanal != null && OJOL.includes(kanal) ? "ojol" : "langsung"];
        const vs = (Array.isArray(vids) ? vids : []).map((x) => (kat.varian as Json | undefined)?.[String(tks(x))]);
        const tambahV = vs.reduce<number>((s, x) => s + (x == null ? 0 : Number(tks(x))), 0);
        items.push({ menu_id: tks(it.menu_id), varian_ids: it.varian_ids ?? [], nama, qty: it.qty == null ? null : Number(tks(it.qty)), harga: hm == null ? null : Number(tks(hm)) + tambahV });
      }
      transaksi.push({ ...v, promo_id: r.promo_id, outlet_id: r.outlet_id, kanal, aturan: snap.aturan ?? null, rincian: js(r.rincian), subtotal_snapshot: nn(r.subtotal), items });
    }
  }
  transaksi.sort((x, y) => (String(y.waktu) > String(x.waktu) ? 1 : String(y.waktu) < String(x.waktu) ? -1 : 0));
  // target kuota memakai konfigurasi SAAT INI; kuota bersama dihitung lintas outlet
  const semua = (await pusat(k)) || (await punyaPeran(k, ["finance"]));
  const outlets = await q(k, "SELECT id, nama FROM outlet WHERE deleted_at IS NULL");
  const scope = new Map<string, Json>();
  for (const row of await q(k, "SELECT * FROM promo_internal__promo WHERE kuota IS NOT NULL")) {
    const p = muatPromo(row);
    const awal = a.d! > String(p.mulai) ? a.d! : String(p.mulai), akhir = a.s! < String(p.selesai) ? a.s! : String(p.selesai);
    const ol: Json[] = [];
    for (const x of outlets) if ((p.semua_outlet || p.outlet_ids.includes(x.id as string)) && (a.o == null || x.id === a.o) && (semua || (await kelola(k, x.id as string)))) ol.push(x);
    if (!ol.length) continue;
    const atur = p.per_menu ? (elemen(p.aturan) as Json[]) : [{}];
    for (let t = awal; t <= akhir; t = tambah(t, 1)) {
      if (!(p.hari ?? []).includes(isodow(t))) continue;
      for (const x of ol) for (const at of atur) {
        const sc = { id: p.id, nama: p.nama, kuota: p.kuota, cakupan: p.cakupan, per_menu: p.per_menu, bersama: p.bersama, versi: p.versi, tanggal: t,
          outlet_id: p.bersama ? null : x.id, outlet: p.bersama ? "Semua outlet (kuota bersama)" : x.nama, menu_id: p.per_menu ? tks(at.menu_id) : "semua" };
        scope.set(JSON.stringify(sc), sc);
      }
    }
  }
  const kuota: Json[] = [];
  for (const x of scope.values()) {
    const rows = await q(k, `SELECT r.rincian, t.created_at, t.id FROM promo_internal__pesanan r JOIN transaksi t ON t.id = r.transaksi_id
      WHERE r.promo_id = ? AND r.tanggal = ? AND r.status = 'pakai' AND t.status = 'lunas' AND (? OR r.outlet_id <=> ?) ORDER BY t.created_at, t.id`, [x.id, x.tanggal, x.bersama, x.outlet_id]);
    const nilai = (r: Json) => (x.per_menu ? Number(tks(((js(r.rincian) ?? {}) as Json)[String(x.menu_id)]) ?? 0) : jumlahRincian(r.rincian) ?? 0);
    let kum = 0, habis: string | null = null;
    for (const r of rows) { kum += nilai(r); if (habis == null && kum >= Number(x.kuota)) habis = String(r.created_at); }
    const menu = x.per_menu ? ((await satu(k, "SELECT nama FROM menu WHERE id = ?", [x.menu_id]))?.nama ?? "Menu arsip") : null;
    kuota.push({ promo_id: x.id, promo: x.nama, tanggal: x.tanggal, outlet_id: x.outlet_id, outlet: x.outlet, menu_id: x.menu_id, menu, habis_at: ts(habis), kuota: x.kuota,
      terpakai: rows.reduce((s, r) => s + nilai(r), 0), cakupan: x.cakupan, versi: x.versi, bersama: x.bersama });
  }
  kuota.sort((x, y) => (String(x.tanggal) < String(y.tanggal) ? -1 : String(x.tanggal) > String(y.tanggal) ? 1 : urutTeks(x.promo, y.promo) || urutTeks(x.outlet, y.outlet) || urutTeks(x.menu_id, y.menu_id)));
  return { transaksi, kuota };
}

/** katalog_promo_marketing() */
export async function katalogPromoMarketing(k: Konteks) {
  const boleh = (await punyaPeran(k, ["owner", "admin_pusat"]))
    || !!(await satu(k, "SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id WHERE t.pengguna_id = ? AND t.peran = 'marketing' AND t.outlet_id IS NULL AND u.status = 'aktif'", [k.uid]));
  if (!boleh) throw new GalatRpc("Hanya Marketing/Owner/Admin Pusat");
  const byNama = <T extends Json>(r: T[]) => r.sort((a, b) => urutNama(a.nama, b.nama));
  const outlets = byNama(await q(k, "SELECT id, nama FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL")).map((o) => ({ id: o.id, nama: o.nama }));
  const menus = byNama(await q(k, "SELECT id, nama, kemasan, harga_langsung, harga_ojol, kategori_id, penyajian, jenis_kemasan FROM menu WHERE mode = 'asli' AND aktif AND deleted_at IS NULL"))
    .map((m) => ({ id: m.id, nama: m.nama, kemasan: m.kemasan ?? null, harga_langsung: nn(m.harga_langsung), harga_ojol: nn(m.harga_ojol), kategori_id: m.kategori_id ?? null, penyajian: m.penyajian ?? null, jenis_kemasan: m.jenis_kemasan ?? null }));
  const variants = byNama(await q(k, "SELECT v.id, v.nama, v.grup, v.menu_id FROM varian v JOIN menu m ON m.id = v.menu_id WHERE v.deleted_at IS NULL AND m.mode = 'asli' AND m.aktif AND m.deleted_at IS NULL"))
    .map((v) => ({ id: v.id, nama: v.nama, grup: v.grup ?? null, menu_id: v.menu_id }));
  const kategori = (await q(k, "SELECT id, nama FROM kategori_menu WHERE mode = 'asli' AND deleted_at IS NULL ORDER BY urutan")).map((x) => ({ id: x.id, nama: x.nama }));
  return { outlets, menus, variants, kategori };
}
