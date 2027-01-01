// M3b: port RPC stok outlet — stok_realtime, kartu_stok_harian, stok/menu_belum_terpotong, potong_susulan_stok,
// transfer_stok_outlet, tujuan_stok_outlet (+ stok_outlet_internal.lihat/pusat, stok_susulan.kandidat).
import { aturanTutupBuku, awalOp, GalatRpc, hariIniWib, q, satu, tambahHari, tengahMalamWib, tglOp, tglOpSql, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, kunci, peranDiOutlet, urutNama, waktuPgJson } from "./umum";
import { tanggalPg } from "./cast-pg";
import { sisip } from "./tulis";
import { geserStok } from "./pos-checkout";

type Json = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const numNull = (v: unknown) => (v == null ? null : Number(v));
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
/** ORDER BY teks (collation PG), NULL di akhir */
const urutTeks = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : urutNama(a, b));
const urutAngka = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : Number(a) - Number(b));
const negasi = (s: string) => (s.startsWith("-") ? s.slice(1) : `-${s}`);

/** auth.uid() aktif */
export async function penggunaAktif(k: Konteks) {
  return k.uid != null && Boolean(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid]));
}
/** stok_outlet_internal.pusat() */
export async function stokPusat(k: Konteks) {
  return (await penggunaAktif(k)) && (await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]));
}
/** stok_outlet_internal.lihat(o) */
export async function lihatStokOutlet(k: Konteks, o: string | null) {
  if (!(await penggunaAktif(k))) return false;
  return (await stokPusat(k)) || ((await punyaPeran(k, ["finance", "hrd", "spv", "manajer_area"])) && (await bolehOutlet(k, o)));
}
/** public.gudang_pusat() */
export const gudangPusat = (k: Konteks) => punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]);

/** nilai_bahan(b) dibulatkan 2 desimal, presisi tinggi seperti numeric PG */
export const NILAI_BAHAN = (b: string) => `ROUND(COALESCE(NULLIF(${b}.harga_pokok, 0), CAST(${b}.harga_beli AS DECIMAL(65,30)) / NULLIF(${b}.konversi, 0), 0), 2)`;

function cekMode(m: unknown) {
  if (m !== "asli" && m !== "simulasi") throw new GalatRpc(`invalid input value for enum mode_data: "${m}"`);
  return m;
}

/** stok_realtime(p_outlet, p_mode) */
export async function stokRealtime(k: Konteks, a: { p_outlet: string | null; p_mode?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode == null ? null : cekMode(a.p_mode);
  const o = a.p_outlet;
  if (o == null) { if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance", "admin_gudang"]))) throw new GalatRpc("Tidak diizinkan"); }
  else if (!(await bolehOutlet(k, o))) throw new GalatRpc("Tidak diizinkan");
  const hari = hariIniWib();
  const awal = tengahMalamWib(tambahHari(hari, -28));
  let tutup: string | null = null;
  if (o != null) tutup = (await satu(k, "SELECT MAX(ditutup_at) t FROM sesi_kas WHERE outlet_id = ? AND mode = ? AND ditutup_at IS NOT NULL", [o, mode]))?.t as string ?? null;
  const g = await q(k, `SELECT m.bahan_id, DATE(m.created_at + INTERVAL 7 HOUR) d,
      -SUM(IF(m.jenis IN ('pemakaian','void','marketing','waste','kiriman_keluar','kiriman_batal','transfer_keluar'), m.jumlah, NULL)) pakai,
      SUM(IF(m.jenis IN ('pembelian','kiriman_masuk','transfer_masuk'), m.jumlah, NULL)) masuk
    FROM mutasi_stok m WHERE m.mode = ? AND m.outlet_id <=> ? AND m.created_at >= ? GROUP BY 1, 2`, [mode, o, awal]);
  const gb = new Map<string, Map<string, Json>>();
  for (const r of g) { const id = String(r.bahan_id); if (!gb.has(id)) gb.set(id, new Map()); gb.get(id)!.set(tgl(r.d), r); }
  const b = await q(k, `SELECT bh.id, bh.nama, bh.kategori, bh.satuan_pakai, bh.satuan_beli, COALESCE(NULLIF(bh.konversi, 0), 1) konversi, COALESCE(bh.stok_min, 0) stok_min,
      ${NILAI_BAHAN("bh")} harga, s.jumlah, s.updated_at,
      ${tutup != null ? "COALESCE(s.jumlah, 0) - COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.bahan_id = bh.id AND m.mode = ? AND m.outlet_id <=> ? AND m.created_at > ?), 0)" : "NULL"} stok_tutup
    FROM bahan bh LEFT JOIN stok s ON s.bahan_id = bh.id AND s.mode = ? AND s.outlet_id <=> ?
    WHERE bh.mode = 'asli' AND bh.deleted_at IS NULL
      AND (EXISTS (SELECT 1 FROM resep r WHERE r.bahan_id = bh.id AND r.deleted_at IS NULL)
        OR EXISTS (SELECT 1 FROM stok s2 WHERE s2.bahan_id = bh.id AND s2.mode = ? AND s2.outlet_id <=> ?) OR bh.id IN (?))`,
    [...(tutup != null ? [mode, o, tutup] : []), mode, o, mode, o, gb.size ? [...gb.keys()] : [""]]);
  b.sort((x, y) => urutTeks(x.kategori, y.kategori) || urutTeks(x.nama, y.nama));
  const bahan = b.map((x) => {
    const gg = gb.get(String(x.id));
    const harian = [];
    for (let i = 28; i >= 0; i--) { const d = tambahHari(hari, -i); harian.push({ tanggal: d, pakai: num(gg?.get(d)?.pakai) }); }
    return { id: x.id, nama: x.nama, kategori: x.kategori, satuan: x.satuan_pakai, satuan_beli: x.satuan_beli, konversi: num(x.konversi), stok_min: num(x.stok_min),
      harga: num(x.harga), stok: num(x.jumlah), diubah: waktu(x.updated_at), stok_tutup: numNull(x.stok_tutup),
      masuk_hari_ini: num(gg?.get(hari)?.masuk), harian };
  });
  let shift: unknown[] = [];
  if (o != null) {
    const ss = await q(k, `SELECT s.id, s.nama_kasir, s.dibuka_at, s.ditutup_at, (SELECT COUNT(*) FROM transaksi t WHERE t.sesi_kas_id = s.id AND t.status = 'lunas') n
      FROM sesi_kas s WHERE s.outlet_id = ? AND s.mode = ? ORDER BY s.dibuka_at DESC LIMIT 6`, [o, mode]);
    for (const s of ss) {
      const bh = await q(k, `SELECT bh.nama, bh.satuan_pakai, -SUM(m.jumlah) jumlah FROM mutasi_stok m JOIN transaksi t ON t.id = m.ref_id JOIN bahan bh ON bh.id = m.bahan_id
        WHERE t.sesi_kas_id = ? AND m.jenis = 'pemakaian' GROUP BY bh.id, bh.nama, bh.satuan_pakai ORDER BY -SUM(m.jumlah) DESC LIMIT 6`, [s.id]);
      shift.push({ id: s.id, kasir: s.nama_kasir, dibuka_at: waktu(s.dibuka_at), ditutup_at: waktu(s.ditutup_at), transaksi: num(s.n),
        bahan: bh.map((r) => ({ nama: r.nama, satuan: r.satuan_pakai, jumlah: num(r.jumlah) })) });
    }
    shift = shift.sort((x, y) => (String((y as Json).dibuka_at) < String((x as Json).dibuka_at) ? -1 : 1));
  }
  return { hari, tutup_terakhir: waktu(tutup), bahan, shift };
}

/** kartu_stok_harian(p_outlet, p_awal, p_akhir) */
export async function kartuStokHarian(k: Konteks, a: { p_outlet: string | null; p_awal: string | null; p_akhir: string | null }) {
  if (!(await penggunaAktif(k))) throw new GalatRpc("Tidak diizinkan");
  if (a.p_outlet == null || !(await lihatStokOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  const aw = tanggalPg(a.p_awal), ak = tanggalPg(a.p_akhir);
  const aturan = await aturanTutupBuku(k);
  if (aw == null || ak == null || ak < aw || Math.round((Date.parse(ak) - Date.parse(aw)) / 864e5) > 92 || ak > tglOp(new Date(), aturan))
    throw new GalatRpc("Pilih periode maksimal 93 hari sampai hari operasional ini");
  const mulai = awalOp(aw, aturan), selesai = awalOp(tambahHari(ak, 1), aturan);
  const o = a.p_outlet;
  const hari = await q(k, `SELECT bahan_id, tanggal,
      COALESCE(SUM(IF(jumlah > 0 AND jenis NOT IN ('void','opname','koreksi','pemakaian','waste','marketing'), jumlah, NULL)), 0) masuk,
      COALESCE(-SUM(IF(jenis = 'pemakaian', jumlah, NULL)), 0) pakai,
      COALESCE(SUM(IF(jenis = 'void', jumlah, NULL)), 0) kembali,
      COALESCE(-SUM(IF(jenis = 'waste', jumlah, NULL)), 0) waste,
      COALESCE(-SUM(IF(jenis = 'marketing', jumlah, NULL)), 0) marketing,
      COALESCE(SUM(IF(jenis = 'opname', jumlah, NULL)), 0) so,
      COALESCE(SUM(IF(jenis = 'koreksi', jumlah, NULL)), 0) koreksi,
      COALESCE(-SUM(IF(jumlah < 0 AND jenis NOT IN ('pemakaian','waste','marketing','opname','koreksi','void'), jumlah, NULL)), 0) keluar_lain
    FROM (SELECT bahan_id, ${tglOpSql("created_at", aturan)} tanggal, jenis, jumlah FROM mutasi_stok WHERE mode = 'asli' AND outlet_id = ? AND created_at >= ? AND created_at < ?) r
    GROUP BY 1, 2 ORDER BY tanggal`, [o, mulai, selesai]);
  const bahan = await q(k, `SELECT kk.bahan_id, b.nama, b.satuan_pakai, b.kategori, b.urutan, COALESCE(s.jumlah, 0) - COALESCE(z.n, 0) akhir, COALESCE(c.minimum, b.stok_min) minimum, COALESCE(c.aktif, TRUE) aktif
    FROM (SELECT bahan_id FROM stok WHERE mode = 'asli' AND outlet_id = ? UNION SELECT bahan_id FROM mutasi_stok WHERE mode = 'asli' AND outlet_id = ? AND created_at >= ? AND created_at < ?) kk
    JOIN bahan b ON b.id = kk.bahan_id
    LEFT JOIN stok s ON s.mode = 'asli' AND s.outlet_id = ? AND s.bahan_id = kk.bahan_id
    LEFT JOIN (SELECT bahan_id, SUM(jumlah) n FROM mutasi_stok WHERE mode = 'asli' AND outlet_id = ? AND created_at >= ? GROUP BY 1) z ON z.bahan_id = kk.bahan_id
    LEFT JOIN setelan_stok_outlet c ON c.outlet_id = ? AND c.bahan_id = kk.bahan_id`, [o, o, mulai, selesai, o, o, selesai, o]);
  bahan.sort((x, y) => urutTeks(x.kategori, y.kategori) || urutAngka(x.urutan, y.urutan) || urutTeks(x.nama, y.nama));
  return {
    bahan: bahan.map((x) => ({ bahan_id: x.bahan_id, nama: x.nama, satuan: x.satuan_pakai, kategori: x.kategori, akhir: num(x.akhir), minimum: numNull(x.minimum), aktif: Boolean(Number(x.aktif)) })),
    hari: hari.map((h) => ({ bahan_id: h.bahan_id, tanggal: tgl(h.tanggal), masuk: num(h.masuk), pakai: num(h.pakai), kembali: num(h.kembali), waste: num(h.waste),
      marketing: num(h.marketing), so: num(h.so), koreksi: num(h.koreksi), keluar_lain: num(h.keluar_lain) })),
  };
}

/** stok_susulan.kandidat(p_outlet, p_dari, p_sampai) sebagai SQL turunan (jumlah DECIMAL utuh). */
const KANDIDAT = `SELECT t.id transaksi_id, CAST(t.nomor AS CHAR) nomor, t.created_at waktu, ri.bahan_id,
    SUM(ri.takaran * x.qty * IF(ri.varian_id IS NULL, 1, (CHAR_LENGTH(CAST(x.varian_ids AS CHAR)) - CHAR_LENGTH(REPLACE(CAST(x.varian_ids AS CHAR), CAST(ri.varian_id AS CHAR), ''))) DIV 36)) jumlah
  FROM transaksi t JOIN item_transaksi x ON x.transaksi_id = t.id
  JOIN resep ri ON ri.menu_id = x.menu_id AND ri.deleted_at IS NULL AND (ri.varian_id IS NULL OR JSON_CONTAINS(x.varian_ids, JSON_QUOTE(ri.varian_id)))
  WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND DATE(t.created_at + INTERVAL 7 HOUR) BETWEEN ? AND ?
    AND NOT EXISTS (SELECT 1 FROM mutasi_stok m WHERE m.ref_id = t.id)
  GROUP BY t.id, t.nomor, t.created_at, ri.bahan_id`;

/** stok_belum_terpotong(p_outlet, p_dari, p_sampai) */
export async function stokBelumTerpotong(k: Konteks, a: { p_outlet: string; p_dari?: string | null; p_sampai?: string | null }) {
  const hari = hariIniWib();
  const d = tanggalPg(a.p_dari) ?? tambahHari(hari, -60), s = tanggalPg(a.p_sampai) ?? hari;
  if (k.uid == null || !(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak berhak");
  const p = [a.p_outlet, d, s];
  const n = await satu(k, `SELECT COUNT(DISTINCT transaksi_id) n FROM (${KANDIDAT}) k`, p);
  const bahan = await q(k, `SELECT b.id, b.nama, b.urutan, b.satuan_pakai, ROUND(kk.jml, 2) jumlah, ROUND(kk.jml * COALESCE(b.harga_pokok, 0)) nilai
    FROM (SELECT bahan_id, SUM(jumlah) jml FROM (${KANDIDAT}) k GROUP BY 1) kk JOIN bahan b ON b.id = kk.bahan_id`, p);
  bahan.sort((x, y) => urutAngka(x.urutan, y.urutan) || urutTeks(x.nama, y.nama));
  const menu = await q(k, `SELECT x.nama, SUM(x.qty) qty, COUNT(DISTINCT x.transaksi_id) n, MAX(t.created_at) terakhir
    FROM item_transaksi x JOIN transaksi t ON t.id = x.transaksi_id
    WHERE x.transaksi_id IN (SELECT transaksi_id FROM (${KANDIDAT}) k) AND EXISTS (SELECT 1 FROM resep r WHERE r.menu_id = x.menu_id AND r.deleted_at IS NULL)
    GROUP BY x.nama ORDER BY qty DESC`, p);
  return {
    dari: d, sampai: s, transaksi: num(n?.n),
    bahan: bahan.map((b) => ({ bahan_id: b.id, nama: b.nama, urutan: numNull(b.urutan), satuan: b.satuan_pakai, jumlah: num(b.jumlah), nilai: num(b.nilai) })),
    menu: menu.map((m) => ({ nama: m.nama, qty: num(m.qty), transaksi: num(m.n), terakhir: waktu(m.terakhir) })),
  };
}

/** menu_belum_terpotong(p_menu) */
export async function menuBelumTerpotong(k: Konteks, a: { p_menu: string }) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "finance", "hrd", "admin_gudang", "spv", "manajer_area"]))) return null;
  const r = await q(k, `SELECT t.id, t.outlet_id, x.qty FROM item_transaksi x JOIN transaksi t ON t.id = x.transaksi_id
    WHERE x.menu_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at > UTC_TIMESTAMP(6) - INTERVAL 60 DAY
      AND NOT EXISTS (SELECT 1 FROM mutasi_stok m WHERE m.ref_id = t.id)`, [a.p_menu]);
  const boleh = new Map<string, boolean>();
  const tx = new Set<string>(); let qty = 0;
  for (const x of r) {
    const o = String(x.outlet_id);
    if (!boleh.has(o)) boleh.set(o, await bolehOutlet(k, o));
    if (!boleh.get(o)) continue;
    tx.add(String(x.id)); qty += num(x.qty);
  }
  return { transaksi: tx.size, qty };
}

/** potong_susulan_stok(p_outlet, p_dari, p_sampai, p_kunci) */
export async function potongSusulanStok(k: Konteks, a: { p_outlet: string; p_dari: string | null; p_sampai: string | null; p_kunci: string | null }) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"])) || !(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  const d = tanggalPg(a.p_dari), s = tanggalPg(a.p_sampai);
  if (d == null || s == null || s < d) throw new GalatRpc("Rentang tanggal tidak valid");
  await kunci(k, `susulan:${a.p_outlet}`);
  const p = [a.p_outlet, d, s];
  const nTx = num((await satu(k, `SELECT COUNT(DISTINCT transaksi_id) n FROM (${KANDIDAT}) k`, p))?.n);
  const rows = await q(k, `SELECT k.transaksi_id, k.nomor, k.waktu, k.bahan_id, CAST(k.jumlah AS CHAR) jumlah,
      DATE_FORMAT(k.waktu + INTERVAL 7 HOUR, '%d/%m %H:%i') jam, k.jumlah * COALESCE(b.harga_pokok, 0) nilai
    FROM (${KANDIDAT}) k JOIN bahan b ON b.id = k.bahan_id`, p);
  const total = rows.length ? (await satu(k, `SELECT ROUND(SUM(k.jumlah * COALESCE(b.harga_pokok, 0))) t FROM (${KANDIDAT}) k JOIN bahan b ON b.id = k.bahan_id`, p))?.t : 0;
  for (const r of rows) await geserStok(k, "asli", a.p_outlet, String(r.bahan_id), negasi(String(r.jumlah)), "pemakaian", String(r.transaksi_id), `Susulan POS #${r.nomor} (${r.jam}, resep baru diisi)`);
  const tot = num(total);
  await catatLog(k, "potong_susulan_stok", "outlet", a.p_outlet, null, { dari: d, sampai: s, transaksi: nTx, baris: rows.length, nilai_hpp: tot, kunci: a.p_kunci });
  return { ok: `${nTx} transaksi dipotong susulan (${rows.length} baris bahan, HPP Rp ${tot.toLocaleString("en-US")}).`, transaksi: nTx, baris: rows.length, nilai: tot };
}

/** transfer_stok_outlet(p_dari, p_ke, p_items, p_catatan) */
export async function transferStokOutlet(k: Konteks, a: { p_dari: string; p_ke: string; p_items: unknown; p_catatan: string | null }) {
  if (a.p_dari === a.p_ke) throw new GalatRpc("Outlet asal dan tujuan sama");
  if (!((await gudangPusat(k)) || (await peranDiOutlet(k, a.p_dari, ["spv"])))) throw new GalatRpc("Hanya Admin Gudang atau SPV outlet asal");
  const items = a.p_items ?? [];
  if (!Array.isArray(items)) throw new GalatRpc(typeof items === "object" ? "cannot get array length of a non-array" : "cannot get array length of a scalar");
  if (items.length === 0) throw new GalatRpc("Belum ada bahan");
  const nd = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [a.p_dari]))?.nama as string | undefined;
  const nk = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [a.p_ke]))?.nama as string | undefined;
  const cat = a.p_catatan == null ? null : a.p_catatan.replace(/^ +| +$/g, "") || null;
  const v = await sisip(k, "transfer_stok", { dari_outlet: a.p_dari, ke_outlet: a.p_ke, items: JSON.stringify(items), catatan: cat });
  for (const it of items as Json[]) {
    const j = it?.jumlah == null ? null : typeof it.jumlah === "string" ? it.jumlah.trim() : JSON.stringify(it.jumlah);
    if (j != null && !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(j)) throw new GalatRpc(`invalid input syntax for type numeric: "${it.jumlah}"`);
    if (j != null && Number(j) <= 0) throw new GalatRpc("Jumlah tidak valid");
    const bahan = it?.bahan_id == null ? null : String(it.bahan_id);
    if (bahan != null && !/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(bahan)) throw new GalatRpc(`invalid input syntax for type uuid: "${bahan}"`);
    const js = j == null ? null : String((await satu(k, "SELECT CAST(CAST(? AS DECIMAL(38,10)) AS CHAR) v", [j]))!.v);
    await geserStok(k, "asli", a.p_dari, bahan as string, js == null ? (null as unknown as string) : negasi(js), "transfer_keluar", String(v.id), nk == null ? null : `Transfer ke ${nk}`);
    await geserStok(k, "asli", a.p_ke, bahan as string, js as string, "transfer_masuk", String(v.id), nd == null ? null : `Transfer dari ${nd}`);
  }
  return v.id;
}

/** tujuan_stok_outlet() */
export async function tujuanStokOutlet(k: Konteks) {
  if (!(await penggunaAktif(k)) || !(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "finance", "hrd", "spv", "manajer_area"]))) return [];
  const r = await q(k, "SELECT id, nama FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL");
  return r.sort((x, y) => urutTeks(x.nama, y.nama)).map((x) => ({ id: x.id, nama: x.nama }));
}
