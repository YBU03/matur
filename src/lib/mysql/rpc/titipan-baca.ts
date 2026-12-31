// M3: port RPC baca titipan — stok_titipan, rekap_titipan, rekap_titipan_barang, rekap_titipan_rentang, pergerakan_titipan_harian.
import { aturanTutupBuku, awalBulan, awalOp, bulanDepan, GalatRpc, hariIniWib, q, selisihHari, tambahHari, tengahMalamWib, tglOpSql, type Konteks } from "./dasar";
import { bolehOutlet } from "./izin";
import { urutNama, waktuPgJson } from "./umum";

type Json = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
/** ORDER BY teks (collation PG), NULL di akhir */
export const urutTeks = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : urutNama(a, b));
const tanggal = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Jual titipan per menu dari POS (tanggal WIB tengah malam) + produk keluar. */
async function jualMenuTitipan(k: Konteks, o: string, sampaiUtc: string | null, mode = "asli", pkSampai: string | null = null, pkMode = true) {
  const pos = await q(k, `SELECT i.menu_id, DATE(t.created_at + INTERVAL 7 HOUR) tgl, SUM(i.qty) qty FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id
    JOIN menu m ON m.id = i.menu_id AND m.titipan AND m.mode = 'asli' AND m.deleted_at IS NULL
    WHERE t.outlet_id = ? AND t.mode = ? AND t.status = 'lunas' ${sampaiUtc ? "AND t.created_at < ?" : ""} GROUP BY 1, 2`, sampaiUtc ? [o, mode, sampaiUtc] : [o, mode]);
  const pk = await q(k, `SELECT JSON_UNQUOTE(JSON_EXTRACT(x.v, '$.menu_id')) menu_id, pk.tanggal tgl, x.v qv FROM produk_keluar pk JOIN JSON_TABLE(pk.items, '$[*]' COLUMNS (v JSON PATH '$')) x
    WHERE pk.outlet_id = ? ${pkMode ? "AND pk.mode = ?" : ""} AND pk.deleted_at IS NULL ${pkSampai ? "AND pk.tanggal <= ?" : ""}`, [o, ...(pkMode ? [mode] : []), ...(pkSampai ? [pkSampai] : [])]);
  return [...pos.map((r) => ({ menu: String(r.menu_id), tgl: tanggal(r.tgl), qty: num(r.qty) })),
    ...pk.map((r) => ({ menu: String(r.menu_id), tgl: tanggal(r.tgl), qty: qtyInt(r.qv) }))];
}
/** (x->>'qty')::int */
function qtyInt(v: unknown) {
  const o = (typeof v === "string" ? JSON.parse(v) : v) as Json;
  const s = o?.qty == null ? null : typeof o.qty === "string" ? o.qty : JSON.stringify(o.qty);
  if (s == null) return 0;
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type integer: "${s}"`);
  return Number(s);
}
function qtyNum(v: unknown) {
  const o = (typeof v === "string" ? JSON.parse(v) : v) as Json;
  const s = o?.qty == null ? null : typeof o.qty === "string" ? o.qty : JSON.stringify(o.qty);
  if (s == null) return 0;
  if (!/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(s)) throw new GalatRpc(`invalid input syntax for type numeric: "${s}"`);
  return Number(s);
}

async function menuTitipan(k: Konteks) {
  const m = await q(k, "SELECT id, nama, produsen, harga_titip, harga_langsung FROM menu WHERE titipan AND mode = 'asli' AND deleted_at IS NULL");
  return m.sort((a, b) => urutTeks(a.produsen, b.produsen) || urutTeks(a.nama, b.nama));
}

/** stok_titipan(p_outlet, p_mode) */
export async function stokTitipan(k: Konteks, a: { p_outlet: string; p_mode?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode;
  if (!(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  const hari = hariIniWib();
  const m = await menuTitipan(k);
  const ids = new Set(m.map((x) => String(x.id)));
  const keluar = (await jualMenuTitipan(k, a.p_outlet, null, String(mode))).filter((x) => ids.has(x.menu));
  const masuk = mode === "asli" ? await q(k, "SELECT menu_id, SUM(qty) total, SUM(IF(tanggal = ?, qty, NULL)) hari_ini, MAX(created_at) terakhir FROM titipan_masuk WHERE outlet_id = ? AND menu_id IS NOT NULL GROUP BY 1", [hari, a.p_outlet]) : [];
  const ms = new Map(masuk.map((r) => [String(r.menu_id), r]));
  return m.map((x) => {
    const id = String(x.id), r = ms.get(id);
    const kk = keluar.filter((z) => z.menu === id);
    const tot = kk.reduce((s, z) => s + z.qty, 0);
    const harian = [];
    for (let i = 28; i >= 0; i--) { const d = tambahHari(hari, -i); harian.push({ tanggal: d, pakai: kk.filter((z) => z.tgl === d).reduce((s, z) => s + z.qty, 0) }); }
    return { id, nama: x.nama, produsen: x.produsen ?? "-", harga_titip: num(x.harga_titip), harga_jual: num(x.harga_langsung),
      masuk_total: num(r?.total), masuk_hari_ini: num(r?.hari_ini), setor_terakhir: r?.terakhir ? waktuPgJson(String(r.terakhir)) : null,
      keluar_total: tot, sisa: num(r?.total) - tot, harian };
  });
}

/** rekap_titipan(p_outlet, p_periode) — rekap bulanan per menu titipan. */
export async function rekapTitipan(k: Konteks, a: { p_outlet: string; p_periode: string }) {
  if (!(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  const aw = awalBulan(a.p_periode), ak = bulanDepan(a.p_periode);
  const m = await menuTitipan(k);
  const batasA = tengahMalamWib(aw);
  const pos = await q(k, `SELECT i.menu_id, SUM(IF(t.created_at >= ?, i.qty, NULL)) bulan_ini, SUM(i.qty) sampai_akhir FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id
    WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at < ? GROUP BY 1`, [batasA, a.p_outlet, tengahMalamWib(ak)]);
  const pk = await q(k, `SELECT x.v qv, pk.tanggal tgl FROM produk_keluar pk JOIN JSON_TABLE(pk.items, '$[*]' COLUMNS (v JSON PATH '$')) x WHERE pk.outlet_id = ? AND pk.deleted_at IS NULL AND pk.tanggal < ?`, [a.p_outlet, ak]);
  const jual = new Map<string, { b: number; s: number }>();
  for (const r of pos) jual.set(String(r.menu_id), { b: num(r.bulan_ini), s: num(r.sampai_akhir) });
  for (const r of pk) {
    const o = (typeof r.qv === "string" ? JSON.parse(r.qv) : r.qv) as Json, id = String(o.menu_id), qn = qtyInt(r.qv);
    const j = jual.get(id) ?? { b: 0, s: 0 }; j.s += qn; if (tanggal(r.tgl) >= aw) j.b += qn; jual.set(id, j);
  }
  const masuk = new Map((await q(k, "SELECT menu_id, SUM(IF(tanggal >= ?, qty, NULL)) bulan_ini, SUM(qty) sampai_akhir FROM titipan_masuk WHERE outlet_id = ? AND tanggal < ? GROUP BY menu_id", [aw, a.p_outlet, ak])).map((r) => [String(r.menu_id), r]));
  return m.map((x) => {
    const j = jual.get(String(x.id)), ms = masuk.get(String(x.id));
    return { menu_id: x.id, nama: x.nama, produsen: x.produsen ?? "-", harga: x.harga_titip == null ? null : num(x.harga_titip),
      masuk: num(ms?.bulan_ini), terjual: j?.b ?? 0, sisa: num(ms?.sampai_akhir) - (j?.s ?? 0),
      tagihan: x.harga_titip == null ? null : (j?.b ?? 0) * num(x.harga_titip) };
  });
}

/** Jual per barang titipan (isi_titipan) — tanggal hari operasional untuk POS. */
async function jualBarang(k: Konteks, o: string, akhir: string) {
  const tb = await aturanTutupBuku(k);
  const pos = await q(k, `SELECT it.barang_id, i.menu_id, ${tglOpSql("t.created_at", tb)} tgl, SUM(i.qty) porsi, SUM(i.qty * it.qty) jumlah
    FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id JOIN isi_titipan it ON it.menu_id = i.menu_id
    WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at < ? GROUP BY 1, 2, 3`, [o, awalOp(tambahHari(akhir, 1), tb)]);
  const pk = await q(k, `SELECT it.barang_id, it.menu_id, pk.tanggal tgl, x.v qv, it.qty iq FROM produk_keluar pk JOIN JSON_TABLE(pk.items, '$[*]' COLUMNS (v JSON PATH '$')) x
    JOIN isi_titipan it ON it.menu_id = JSON_UNQUOTE(JSON_EXTRACT(x.v, '$.menu_id'))
    WHERE pk.outlet_id = ? AND pk.mode = 'asli' AND pk.deleted_at IS NULL AND pk.tanggal <= ?`, [o, akhir]);
  return [...pos.map((r) => ({ barang: String(r.barang_id), menu: String(r.menu_id), tgl: tanggal(r.tgl), porsi: num(r.porsi), jumlah: num(r.jumlah) })),
    ...pk.map((r) => { const qn = qtyNum(r.qv); return { barang: String(r.barang_id), menu: String(r.menu_id), tgl: tanggal(r.tgl), porsi: qn, jumlah: qn * num(r.iq) }; })];
}
const rentangSah = (aw: string | null, ak: string | null, maks: number) => aw != null && ak != null && ak >= aw && selisihHari(aw, ak) <= maks;

/** rekap_titipan_barang(p_outlet, p_awal, p_akhir) */
export async function rekapTitipanBarang(k: Konteks, a: { p_outlet: string; p_awal: string | null; p_akhir: string | null }) {
  if (k.uid == null || !(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (!rentangSah(a.p_awal, a.p_akhir, 366)) throw new GalatRpc("Rentang tanggal tidak valid");
  const aw = a.p_awal!, ak = a.p_akhir!;
  const jual = await jualBarang(k, a.p_outlet, ak);
  const j = new Map<string, { awal: number; periode: number }>(), asalM = new Map<string, Map<string, { porsi: number; jumlah: number }>>();
  for (const x of jual) {
    const r = j.get(x.barang) ?? { awal: 0, periode: 0 };
    if (x.tgl < aw) r.awal += x.jumlah; else {
      r.periode += x.jumlah;
      const mm = asalM.get(x.barang) ?? new Map(); const s = mm.get(x.menu) ?? { porsi: 0, jumlah: 0 }; s.porsi += x.porsi; s.jumlah += x.jumlah; mm.set(x.menu, s); asalM.set(x.barang, mm);
    }
    j.set(x.barang, r);
  }
  const namaMenu = new Map((await q(k, "SELECT id, nama FROM menu")).map((r) => [String(r.id), r.nama]));
  const ms = new Map((await q(k, `SELECT barang_id, SUM(IF(tanggal < ?, qty, 0)) awal, SUM(IF(tanggal >= ? AND qty > 0, qty, 0)) masuk, -SUM(IF(tanggal >= ? AND qty < 0, qty, 0)) keluar
    FROM titipan_masuk WHERE outlet_id = ? AND barang_id IS NOT NULL AND tanggal <= ? GROUP BY 1`, [aw, aw, aw, a.p_outlet, ak])).map((r) => [String(r.barang_id), r]));
  const kel = (x: unknown) => (x === "dessert" ? 0 : x === "snack" ? 1 : 2);
  const b = (await q(k, "SELECT * FROM barang_titipan")).filter((x) => x.aktif || ms.has(String(x.id)) || j.has(String(x.id)))
    .sort((x, y) => kel(x.kelompok) - kel(y.kelompok) || (x.urutan == null ? (y.urutan == null ? 0 : 1) : y.urutan == null ? -1 : num(x.urutan) - num(y.urutan)) || urutTeks(x.nama, y.nama));
  return b.map((x) => {
    const id = String(x.id), m = ms.get(id), jj = j.get(id);
    const asal = [...(asalM.get(id) ?? new Map()).entries()].filter(([mid]) => namaMenu.has(mid)).sort((p, r) => r[1].jumlah - p[1].jumlah)
      .map(([mid, s]) => ({ menu: namaMenu.get(mid), porsi: s.porsi, jumlah: s.jumlah }));
    const awal = num(m?.awal), masuk = num(m?.masuk), keluar = num(m?.keluar);
    return { barang_id: id, nama: x.nama, kelompok: x.kelompok, satuan: x.satuan, harga: num(x.harga), produsen: x.produsen ?? "-", keterangan: x.keterangan, aktif: Boolean(x.aktif),
      awal: awal - (jj?.awal ?? 0), masuk, keluar, terjual: jj?.periode ?? 0, sisa: awal + masuk - keluar - (jj?.awal ?? 0) - (jj?.periode ?? 0),
      tagihan: Math.sign((jj?.periode ?? 0) * num(x.harga)) * Math.round(Math.abs((jj?.periode ?? 0) * num(x.harga))), asal };
  });
}

/** rekap_titipan_rentang → operasional_outlet_internal.titipan_rentang */
export async function rekapTitipanRentang(k: Konteks, a: { p_outlet: string; p_awal: string | null; p_akhir: string | null }) {
  if (k.uid == null || !(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (!rentangSah(a.p_awal, a.p_akhir, 366)) throw new GalatRpc("Rentang tanggal tidak valid");
  const aw = a.p_awal!, ak = a.p_akhir!;
  const m = await menuTitipan(k);
  const ids = new Set(m.map((x) => String(x.id)));
  const jual = (await jualMenuTitipan(k, a.p_outlet, tengahMalamWib(tambahHari(ak, 1)), "asli", ak)).filter((x) => ids.has(x.menu));
  const ms = new Map((await q(k, `SELECT menu_id, SUM(IF(tanggal < ?, qty, 0)) awal, SUM(IF(tanggal >= ? AND qty > 0, qty, 0)) masuk, -SUM(IF(tanggal >= ? AND qty < 0, qty, 0)) keluar
    FROM titipan_masuk WHERE outlet_id = ? AND tanggal <= ? GROUP BY menu_id`, [aw, aw, aw, a.p_outlet, ak])).map((r) => [String(r.menu_id), r]));
  return m.map((x) => {
    const id = String(x.id), s = ms.get(id);
    const jA = jual.filter((z) => z.menu === id && z.tgl < aw).reduce((t, z) => t + z.qty, 0), jP = jual.filter((z) => z.menu === id && z.tgl >= aw).reduce((t, z) => t + z.qty, 0);
    const awal = num(s?.awal), masuk = num(s?.masuk), keluar = num(s?.keluar);
    return { menu_id: id, nama: x.nama, produsen: x.produsen ?? "-", harga: x.harga_titip == null ? null : num(x.harga_titip), awal: awal - jA, masuk, keluar, terjual: jP,
      sisa: awal + masuk - keluar - jA - jP, tagihan: x.harga_titip == null ? null : jP * num(x.harga_titip) };
  });
}

/** pergerakan_titipan_harian(p_outlet, p_awal, p_akhir) */
export async function pergerakanTitipanHarian(k: Konteks, a: { p_outlet: string; p_awal: string | null; p_akhir: string | null }) {
  if (k.uid == null || !(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (!rentangSah(a.p_awal, a.p_akhir, 92)) throw new GalatRpc("Rentang tanggal tidak valid (maks. 93 hari)");
  const aw = a.p_awal!, ak = a.p_akhir!;
  const jual = await jualBarang(k, a.p_outlet, ak);
  const ms = (await q(k, "SELECT barang_id, tanggal, COALESCE(jenis, 'masuk') jenis, qty FROM titipan_masuk WHERE outlet_id = ? AND barang_id IS NOT NULL AND tanggal <= ?", [a.p_outlet, ak]))
    .map((r) => ({ barang: String(r.barang_id), tgl: tanggal(r.tanggal), jenis: String(r.jenis), qty: num(r.qty) }));
  const awal: Record<string, number> = {};
  for (const r of ms) if (r.tgl < aw) awal[r.barang] = (awal[r.barang] ?? 0) + r.qty;
  for (const r of jual) if (r.tgl < aw) awal[r.barang] = (awal[r.barang] ?? 0) - r.jumlah;
  const hari = new Map<string, Json & { barang_id: string; tanggal: string }>();
  const ambil = (b: string, t: string) => { const kk = `${b}|${t}`; let h = hari.get(kk); if (!h) { h = { barang_id: b, tanggal: t, masuk: 0, retur: 0, rusak: 0, koreksi: 0, terjual: 0, catatan: 0 }; hari.set(kk, h); } return h as Record<string, number> & { barang_id: string; tanggal: string }; };
  for (const r of ms) if (r.tgl >= aw) {
    const h = ambil(r.barang, r.tgl), kk = ["masuk", "retur", "rusak"].includes(r.jenis) ? r.jenis : "koreksi";
    h[kk] += kk === "retur" || kk === "rusak" ? -r.qty : r.qty; h.catatan += 1;
  }
  for (const r of jual) if (r.tgl >= aw) ambil(r.barang, r.tgl).terjual += r.jumlah;
  const daftar = [...hari.values()].sort((x, y) => (x.tanggal < y.tanggal ? -1 : x.tanggal > y.tanggal ? 1 : x.barang_id < y.barang_id ? -1 : 1));
  return { awal, hari: daftar };
}
