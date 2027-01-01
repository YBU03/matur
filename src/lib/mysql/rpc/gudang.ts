// M3b: port RPC gudang — pergerakan_stok_gudang, forecast_stok, atur_buffer_forecast, atur_dokumen_gudang_lengkap, laporan_laba_gudang.
import { createHash } from "node:crypto";
import { GalatRpc, hariIniWib, q, satu, tengahMalamWib, tambahHari, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, keJsonPg, waktuPgJson } from "./umum";
import { tanggalPg } from "./cast-pg";
import { penggunaAktif } from "./stok-outlet";

type Json = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const numNull = (v: unknown) => (v == null ? null : Number(v));
const tgl = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const panjang = (s: string) => [...s].length;
const hari = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const WIB = (kol: string) => `DATE(${kol} + INTERVAL 7 HOUR)`;

/** gudang_internal.boleh(tulis) */
export async function bolehGudang(k: Konteks, tulis = false) {
  return (await penggunaAktif(k)) && (await punyaPeran(k, tulis ? ["owner", "admin_pusat", "admin_gudang"] : ["owner", "admin_pusat", "admin_gudang", "finance"]));
}
/** gudang_internal.boleh_lihat_stok() */
const bolehLihatStok = (k: Konteks) => k.uid != null && punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "finance"]);

/** pergerakan_stok_gudang(p_awal, p_akhir, p_grain) */
export async function pergerakanStokGudang(k: Konteks, a: { p_awal: string | null; p_akhir: string | null; p_grain: string | null }) {
  if (!(await bolehLihatStok(k))) throw new GalatRpc("Tidak berwenang melihat pergerakan stok");
  const aw = tanggalPg(a.p_awal), ak = tanggalPg(a.p_akhir), g = a.p_grain;
  if (aw == null || ak == null || ak < aw || hari(aw, ak) > 366) throw new GalatRpc("Rentang tanggal tidak valid (maks. 1 tahun)");
  if (g == null || !["hari", "minggu", "bulan"].includes(g)) throw new GalatRpc("Pilih harian, mingguan atau bulanan");
  if (g === "hari" && hari(aw, ak) > 92) throw new GalatRpc("Tampilan harian maksimal 3 bulan");
  const mulai = tengahMalamWib(aw), selesai = tengahMalamWib(tambahHari(ak, 1));
  const d = WIB("m.created_at");
  const p = g === "hari" ? d : g === "minggu" ? `DATE_SUB(${d}, INTERVAL WEEKDAY(${d}) DAY)` : `DATE_FORMAT(${d}, '%Y-%m-01')`;
  const per = await q(k, `SELECT ${p} p, m.bahan_id,
      COALESCE(SUM(IF(m.jenis = 'pembelian', m.jumlah, NULL)), 0) masuk, COALESCE(-SUM(IF(m.jenis = 'kiriman_keluar', m.jumlah, NULL)), 0) keluar,
      COALESCE(-SUM(IF(m.jenis = 'waste', m.jumlah, NULL)), 0) waste, COALESCE(SUM(IF(m.jenis IN ('opname','koreksi'), m.jumlah, NULL)), 0) sesuai,
      COALESCE(SUM(IF(m.jenis NOT IN ('pembelian','kiriman_keluar','waste','opname','koreksi'), m.jumlah, NULL)), 0) lain
    FROM mutasi_stok m WHERE m.mode = 'asli' AND m.outlet_id IS NULL AND m.created_at >= ? AND m.created_at < ? GROUP BY 1, 2 ORDER BY p`, [mulai, selesai]);
  const sal = await q(k, `SELECT s.bahan_id,
      s.jumlah - COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.mode = 'asli' AND m.outlet_id IS NULL AND m.bahan_id = s.bahan_id AND m.created_at >= ?), 0) a,
      s.jumlah - COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.mode = 'asli' AND m.outlet_id IS NULL AND m.bahan_id = s.bahan_id AND m.created_at >= ?), 0) b
    FROM stok s WHERE s.mode = 'asli' AND s.outlet_id IS NULL`, [mulai, selesai]);
  return {
    periode: per.map((r) => ({ p: tgl(r.p), b: r.bahan_id, masuk: num(r.masuk), keluar: num(r.keluar), waste: num(r.waste), sesuai: num(r.sesuai), lain: num(r.lain) })),
    saldo: Object.fromEntries(sal.map((r) => [String(r.bahan_id), [num(r.a), num(r.b)]])),
  };
}

/** forecast_stok(p_outlet, p_bulan) */
export async function forecastStok(k: Konteks, a: { p_outlet: string | null; p_bulan: number | null }) {
  if (!(await bolehLihatStok(k))) throw new GalatRpc("Tidak berwenang melihat forecast");
  const b = a.p_bulan;
  if (b == null || b < 1 || b > 12) throw new GalatRpc("Jumlah bulan 1-12");
  const hi = hariIniWib();
  const [y, m] = hi.split("-").map(Number);
  const t = (y * 12 + (m - 1)) - b;
  const mulai = tengahMalamWib(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`);
  const o = a.p_outlet;
  const bln = await q(k, `SELECT * FROM (SELECT DATE_FORMAT(${WIB("m.created_at")}, '%Y-%m-01') p, m.bahan_id,
      COALESCE(-SUM(IF(m.outlet_id IS NULL AND m.jenis = 'kiriman_keluar' AND (? IS NULL OR EXISTS (SELECT 1 FROM kiriman k WHERE k.id = m.ref_id AND k.outlet_id = ?)), m.jumlah, NULL)), 0) kirim,
      COALESCE(-SUM(IF(m.outlet_id IS NOT NULL AND m.jenis IN ('pemakaian','void','marketing') AND (? IS NULL OR m.outlet_id = ?), m.jumlah, NULL)), 0) pakai
    FROM mutasi_stok m WHERE m.mode = 'asli' AND m.created_at >= ? GROUP BY 1, 2) x WHERE kirim <> 0 OR pakai <> 0 ORDER BY p`, [o, o, o, o, mulai]);
  const sg = await q(k, "SELECT bahan_id, jumlah FROM stok WHERE mode = 'asli' AND outlet_id IS NULL");
  const so = await q(k, `SELECT bahan_id, SUM(jumlah) j FROM stok WHERE mode = 'asli' AND outlet_id IS NOT NULL ${o != null ? "AND outlet_id = ?" : ""} GROUP BY 1`, o != null ? [o] : []);
  const aw = await satu(k, `SELECT MIN(${WIB("created_at")}) d FROM mutasi_stok WHERE mode = 'asli' AND ((outlet_id IS NULL AND jenis = 'kiriman_keluar') OR (outlet_id IS NOT NULL AND jenis IN ('pemakaian','void','marketing')))`);
  const buf = await satu(k, "SELECT buffer_forecast FROM pengaturan_gudang WHERE id");
  return {
    bulan: bln.map((r) => ({ p: tgl(r.p), b: r.bahan_id, kirim: num(r.kirim), pakai: num(r.pakai) })),
    stok_gudang: Object.fromEntries(sg.map((r) => [String(r.bahan_id), num(r.jumlah)])),
    stok_outlet: Object.fromEntries(so.map((r) => [String(r.bahan_id), num(r.j)])),
    awal_data: tgl(aw?.d), hari_ini: hi, buffer: numNull(buf?.buffer_forecast),
  };
}

/** atur_buffer_forecast(p_persen) */
export async function aturBufferForecast(k: Konteks, a: { p_persen: number | string | null }) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Admin Gudang yang dapat mengubah buffer");
  const pp = a.p_persen == null ? null : Number(a.p_persen);
  if (pp == null || pp < 0 || pp > 200) throw new GalatRpc("Buffer 0-200%");
  const lama = await satu(k, "SELECT buffer_forecast FROM pengaturan_gudang WHERE id FOR UPDATE");
  const baru = (await satu(k, "SELECT CAST(ROUND(CAST(? AS DECIMAL(38,10)), 2) AS CHAR) v", [String(a.p_persen)]))!.v;
  await k.c.query("UPDATE pengaturan_gudang SET buffer_forecast = ?, updated_at = ? WHERE id", [baru, kini()]);
  await catatLog(k, "buffer_forecast", "pengaturan_gudang", null, numNull(lama?.buffer_forecast), Number(baru));
  return null;
}

/** atur_dokumen_gudang_lengkap(p_alamat, p_logo, p_versi, p_judul, p_telepon) */
export async function aturDokumenGudangLengkap(k: Konteks, a: { p_alamat: string | null; p_logo: string | null; p_versi: number | null; p_judul: (string | null)[] | null; p_telepon: string | null }) {
  const tel = trimPg(a.p_telepon ?? "");
  if (panjang(tel) < 5 || panjang(tel) > 40) throw new GalatRpc("Nomor Gudang wajib 5-40 karakter");
  // gudang_internal.dokumen_ttd
  const pj = a.p_judul;
  if (pj == null || pj.length !== 4 || pj.some((x) => x == null)) throw new GalatRpc("Judul kotak tanda tangan wajib 4 isian");
  const j = pj.map((x) => trimPg(String(x)));
  if (j.some((x) => panjang(x) > 40)) throw new GalatRpc("Judul kotak tanda tangan maksimal 40 karakter");
  // gudang_internal.dokumen
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin gudang/pusat/owner aktif");
  if (a.p_alamat == null || panjang(trimPg(a.p_alamat)) < 10 || panjang(trimPg(a.p_alamat)) > 600) throw new GalatRpc("Alamat wajib 10-600 karakter");
  if (a.p_logo != null && (!/^logo\/[0-9a-f-]{36}\.(png|jpg)$/.test(a.p_logo) || !(await objekAda(k, "dokumen-gudang", a.p_logo)))) throw new GalatRpc("Logo belum berhasil diunggah");
  const lama = await satu(k, "SELECT * FROM pengaturan_dokumen_gudang WHERE id FOR UPDATE");
  if (a.p_versi == null || lama == null || Number(lama.versi) !== Number(a.p_versi)) throw new GalatRpc("Pengaturan sudah berubah. Muat ulang dahulu");
  await k.c.query("UPDATE pengaturan_dokumen_gudang SET alamat = ?, logo_path = ?, versi = versi + 1, updated_at = ? WHERE id", [trimPg(a.p_alamat), a.p_logo, kini()]);
  await catatLog(k, "pengaturan_dokumen_gudang", "pengaturan_dokumen_gudang", null, keJsonPg("pengaturan_dokumen_gudang", lama), { alamat: trimPg(a.p_alamat), logo_path: a.p_logo });
  await k.c.query("UPDATE pengaturan_dokumen_gudang SET judul_ttd = ? WHERE id", [JSON.stringify(j)]);
  await catatLog(k, "judul_ttd_dokumen_gudang", "pengaturan_dokumen_gudang", null, null, { judul_ttd: j });
  await k.c.query("UPDATE pengaturan_dokumen_gudang SET telepon = ? WHERE id", [tel]);
  await catatLog(k, "telepon_gudang", "pengaturan_dokumen_gudang", null, null, { telepon: tel });
  return null;
}

/** storage.objects — berkas dipindah pada M5; sebelum itu belum ada objek. */
export async function objekAda(k: Konteks, bucket: string, nama: string) {
  if (!(await satu(k, "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'storage__objects'"))) return false;
  return Boolean(await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = ? AND name = ?", [bucket, nama]));
}

/** trim_scale(numeric) sebagai teks */
const trimScale = (v: unknown) => { if (v == null) return "null"; const s = String(v); return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s; };
/** gudang_internal.basis_dokumen(kid): md5 teks jsonb [[id, qty, harga], …] */
export async function basisDokumen(k: Konteks, kid: string) {
  const r = await q(k, `SELECT i.id, IF(k.status = 'diterima' OR k.pemeriksaan_status IN ('selesai','selisih'), COALESCE(i.qty_diterima, i.qty), i.qty) qty, i.harga
    FROM kiriman k JOIN item_kiriman i ON i.kiriman_id = k.id WHERE k.id = ? ORDER BY i.id`, [kid]);
  const teks = r.length ? `[${r.map((x) => `["${x.id}", ${trimScale(x.qty)}, ${x.harga == null ? "null" : String(x.harga)}]`).join(", ")}]` : "[]";
  return createHash("md5").update(teks).digest("hex");
}

/** laporan_laba_gudang(p_awal, p_akhir, p_outlet, p_bahan) */
export async function laporanLabaGudang(k: Konteks, a: { p_awal: string | null; p_akhir: string | null; p_outlet?: string | null; p_bahan?: string | null }) {
  if (!(await bolehGudang(k))) throw new GalatRpc("Tidak berwenang membaca laporan gudang");
  const aw = tanggalPg(a.p_awal), ak = tanggalPg(a.p_akhir), ol = a.p_outlet ?? null, bh = a.p_bahan ?? null;
  if (aw == null || ak == null || ak < aw || hari(aw, ak) > 366) throw new GalatRpc("Pilih periode maksimal 366 hari");
  // PostgreSQL mengekspansi items (jsonb_array_elements) sebelum filter kiriman → items non-array mana pun menggagalkan laporan.
  const bukanArray = await satu(k, "SELECT JSON_TYPE(r.items) t FROM penerimaan_kiriman r WHERE JSON_TYPE(r.items) <> 'ARRAY' LIMIT 1");
  if (bukanArray) throw new GalatRpc(bukanArray.t === "OBJECT" ? "cannot extract elements from an object" : "cannot extract elements from a scalar");
  const terima = await q(k, `SELECT * FROM (
      SELECT k.id, k.nomor, k.outlet_id, ot.nama outlet, COALESCE(k.kepemilikan_snapshot, ot.kepemilikan, 'Lainnya') kepemilikan, r.waktu, i.bahan_id, i.nama, i.harga, c.hpp hpp_gudang, z.baik qty
      FROM penerimaan_kiriman r JOIN kiriman k ON k.id = r.kiriman_id JOIN outlet ot ON ot.id = k.outlet_id
      JOIN JSON_TABLE(r.items, '$[*]' COLUMNS (zid VARCHAR(64) PATH '$.id', baik VARCHAR(64) PATH '$.baik')) z
      JOIN item_kiriman i ON i.id = z.zid AND i.kiriman_id = k.id
      LEFT JOIN gudang_internal__hpp_kiriman c ON c.item_id = i.id WHERE k.mode = 'asli' AND k.deleted_at IS NULL AND k.status <> 'batal'
      UNION ALL
      SELECT k.id, k.nomor, k.outlet_id, ot.nama, COALESCE(k.kepemilikan_snapshot, ot.kepemilikan, 'Lainnya'), k.diterima_at, i.bahan_id, i.nama, i.harga, c.hpp, CAST(i.qty_diterima AS CHAR)
      FROM kiriman k JOIN item_kiriman i ON i.kiriman_id = k.id JOIN outlet ot ON ot.id = k.outlet_id LEFT JOIN gudang_internal__hpp_kiriman c ON c.item_id = i.id
      WHERE k.mode = 'asli' AND k.status = 'diterima' AND k.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM penerimaan_kiriman r WHERE r.kiriman_id = k.id)) x
    WHERE ${WIB("x.waktu")} BETWEEN ? AND ? AND (? IS NULL OR x.outlet_id = ?) AND (? IS NULL OR x.bahan_id = ?) ORDER BY x.waktu DESC`, [aw, ak, ol, ol, bh, bh]);
  const rows = terima.filter((x) => x.qty != null && Number(x.qty) > 0).map((x) => ({ id: x.id, nomor: x.nomor, outlet_id: x.outlet_id, outlet: x.outlet, kepemilikan: x.kepemilikan,
    waktu: waktu(x.waktu), bahan_id: x.bahan_id, nama: x.nama, harga: numNull(x.harga), hpp_gudang: numNull(x.hpp_gudang), qty: Number(x.qty) }));
  const biaya = bh == null ? await q(k, `SELECT * FROM biaya_gudang b WHERE b.deleted_at IS NULL AND b.tanggal BETWEEN ? AND ? AND (? IS NULL OR b.outlet_id = ?) ORDER BY b.tanggal DESC, b.created_at DESC`, [aw, ak, ol, ol]) : [];
  const mutasi = ol == null ? await q(k, `SELECT m.id, b.nama, m.jenis, m.jumlah, m.hpp_gudang, ${WIB("m.created_at")} tanggal FROM mutasi_stok m JOIN bahan b ON b.id = m.bahan_id
    WHERE m.mode = 'asli' AND m.outlet_id IS NULL AND m.jenis IN ('opname','waste') AND ${WIB("m.created_at")} BETWEEN ? AND ? AND (? IS NULL OR m.bahan_id = ?)`, [aw, ak, bh, bh]) : [];
  const invoice = bh == null ? await q(k, `SELECT k.id, k.nomor, o.nama outlet, COALESCE(k.kepemilikan_snapshot, o.kepemilikan) kepemilikan, ${WIB("k.diterima_at")} tanggal, a.nilai, a.keterangan
    FROM invoice_penyesuaian_gudang a JOIN kiriman k ON k.id = a.kiriman_id JOIN outlet o ON o.id = k.outlet_id
    WHERE k.mode = 'asli' AND k.deleted_at IS NULL AND k.status = 'diterima' AND a.nilai <> 0 AND ${WIB("k.diterima_at")} BETWEEN ? AND ? AND (? IS NULL OR k.outlet_id = ?)`, [aw, ak, ol, ol]) : [];
  const dok = bh == null ? await q(k, `SELECT k.id, k.nomor, o.nama outlet, ${WIB("k.diterima_at")} tanggal, d.terbit FROM dokumen_kiriman_gudang d JOIN kiriman k ON k.id = d.kiriman_id JOIN outlet o ON o.id = k.outlet_id
    WHERE d.jenis = 'invoice' AND d.terbit IS NOT NULL AND k.mode = 'asli' AND k.deleted_at IS NULL AND k.status = 'diterima' AND ${WIB("k.diterima_at")} BETWEEN ? AND ? AND (? IS NULL OR k.outlet_id = ?)`, [aw, ak, ol, ol]) : [];
  const dokumen = [];
  for (const d of dok) {
    const t = (typeof d.terbit === "string" ? JSON.parse(d.terbit) : d.terbit) as Json;
    const basis = t && typeof t === "object" && !Array.isArray(t) && t.basis != null ? (typeof t.basis === "string" ? t.basis : JSON.stringify(t.basis)) : null;
    const cocok = basis != null && basis === (await basisDokumen(k, String(d.id)));
    const baris = cocok && t.baris && typeof t.baris === "object" && !Array.isArray(t.baris) ? Object.values(t.baris as Json) as Json[] : [];
    const jml = (kk: string) => baris.reduce((s, v) => s + (v?.[kk] == null ? 0 : Number(v[kk])), 0);
    dokumen.push({ id: d.id, nomor: d.nomor, outlet: d.outlet, tanggal: tgl(d.tanggal), perlu_tinjau: !cocok, diskon: cocok ? jml("diskon") : 0, pajak: cocok ? jml("pajak") : 0 });
  }
  return {
    rows, biaya: biaya.map((b) => keJsonPg("biaya_gudang", b)),
    mutasi: mutasi.map((m) => ({ id: m.id, nama: m.nama, jenis: m.jenis, jumlah: num(m.jumlah), hpp: numNull(m.hpp_gudang), tanggal: tgl(m.tanggal) })),
    invoice: invoice.map((x) => ({ id: x.id, nomor: x.nomor, outlet: x.outlet, kepemilikan: x.kepemilikan, tanggal: tgl(x.tanggal), nilai: numNull(x.nilai), keterangan: x.keterangan })),
    dokumen,
  };
}
