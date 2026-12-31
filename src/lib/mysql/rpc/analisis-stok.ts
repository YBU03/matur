// M3b: port cek_resep_menu, analisis_menu_jam (marketing_internal), persediaan_bulanan.
import { aturanTutupBuku, awalBulan, awalOp, bulanDepan, GalatRpc, q, satu, tambahHari, tglOp, tglOpSql, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { peranDiOutlet, urutNama, waktuPgJson } from "./umum";
import { bigintPg, tanggalPg, teks, uuidPg } from "./cast-pg";
import { lihatStokOutlet, penggunaAktif, stokPusat } from "./stok-outlet";
import { rekapTitipan } from "./titipan-baca";

type Json = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const numNull = (v: unknown) => (v == null ? null : Number(v));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const urutTeks = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : urutNama(a, b));
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
/** round(x) PostgreSQL numeric→bigint: setengah menjauhi nol */
const bulat = (v: unknown) => (v == null ? null : Math.sign(Number(v)) * Math.round(Math.abs(Number(v))));

/** cek_resep_menu(p_outlet, p_hari) */
export async function cekResepMenu(k: Konteks, a: { p_outlet?: string | null; p_hari?: number | null }) {
  const o = a.p_outlet ?? null;
  if (!(await penggunaAktif(k))) throw new GalatRpc("Tidak diizinkan");
  if (o != null && !(await lihatStokOutlet(k, o))) throw new GalatRpc("Tidak diizinkan");
  if (o == null && !((await stokPusat(k)) || (await punyaPeran(k, ["finance", "hrd", "manajer_area"])))) throw new GalatRpc("Pilih outlet yang diizinkan");
  const hari = Math.min(Math.max(a.p_hari === undefined || a.p_hari === null ? 30 : Number(a.p_hari), 1), 366);
  const kand = await q(k, `SELECT id FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL ${o != null ? "AND id = ?" : ""}`, o != null ? [o] : []);
  const lokasi: string[] = [];
  for (const x of kand) if (await lihatStokOutlet(k, String(x.id))) lokasi.push(String(x.id));
  const m = await q(k, `SELECT j.menu_id, j.qty, j.terakhir, mn.nama, mn.titipan, ind.nama induk,
      EXISTS (SELECT 1 FROM resep r WHERE r.menu_id = j.menu_id AND r.deleted_at IS NULL) ada_resep, EXISTS (SELECT 1 FROM isi_titipan it WHERE it.menu_id = j.menu_id) ada_isi
    FROM (SELECT i.menu_id, SUM(i.qty) qty, MAX(t.created_at) terakhir FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id
      WHERE t.mode = 'asli' AND t.status = 'lunas' AND t.created_at >= UTC_TIMESTAMP(6) - INTERVAL ? DAY AND t.outlet_id IN (?) GROUP BY 1) j
    JOIN menu mn ON mn.id = j.menu_id LEFT JOIN menu ind ON ind.id = mn.induk_id ORDER BY j.qty DESC`, [hari, lokasi.length ? lokasi : [""]]);
  const baris = (r: Json) => ({ menu_id: r.menu_id, nama: r.nama, induk: r.induk, terjual: num(r.qty), terakhir: waktu(r.terakhir) });
  const tt = await q(k, "SELECT id, nama, harga_langsung FROM menu mn WHERE mn.mode = 'asli' AND mn.deleted_at IS NULL AND mn.aktif AND mn.titipan AND COALESCE(mn.harga_titip, 0) <= 0");
  const tak = await q(k, `SELECT b.id, b.nama, b.satuan_pakai, b.kategori FROM bahan b WHERE b.mode = 'asli' AND b.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM resep r JOIN menu mn ON mn.id = r.menu_id AND mn.deleted_at IS NULL WHERE r.bahan_id = b.id AND r.deleted_at IS NULL)`);
  const jg = await q(k, `SELECT mn.id, mn.nama menu, b.nama bahan, r.takaran, b.satuan_pakai FROM resep r JOIN bahan b ON b.id = r.bahan_id JOIN menu mn ON mn.id = r.menu_id
    WHERE r.deleted_at IS NULL AND mn.deleted_at IS NULL AND mn.mode = 'asli' AND r.takaran > 0
      AND ((LOWER(b.satuan_pakai) IN ('g','gr','gram','ml') AND r.takaran < 0.05) OR (LOWER(b.satuan_pakai) NOT IN ('g','gr','gram','ml','kg','l','liter') AND r.takaran < 0.1))`);
  const hj = await q(k, `SELECT * FROM (SELECT b.id, b.nama, b.satuan_pakai, b.harga_pokok, b.satuan_beli, b.konversi,
      CAST(COALESCE(NULLIF(b.harga_jual_gudang, 0), NULLIF(b.harga_beli, 0)) AS DECIMAL(65,30)) / NULLIF(b.konversi, 0) acuan
      FROM bahan b WHERE b.mode = 'asli' AND b.deleted_at IS NULL) b WHERE b.harga_pokok > 0 AND b.acuan > 0 AND (b.harga_pokok > b.acuan * 3 OR b.harga_pokok < b.acuan / 3)`);
  const th = await q(k, `SELECT mn.id, mn.nama menu, b.nama bahan, r.takaran, b.satuan_pakai,
      (SELECT b2.nama FROM bahan b2 WHERE b2.mode = 'asli' AND b2.deleted_at IS NULL AND LOWER(b2.nama) = LOWER(b.nama) LIMIT 1) pengganti
    FROM resep r JOIN bahan b ON b.id = r.bahan_id JOIN menu mn ON mn.id = r.menu_id WHERE r.deleted_at IS NULL AND mn.deleted_at IS NULL AND mn.mode = 'asli' AND b.deleted_at IS NOT NULL`);
  const pakaiNama = <T extends Json>(x: T[], kk: string) => x.sort((p, r) => urutTeks(p[kk], r[kk]));
  return {
    tanpa_resep: m.filter((r) => r.titipan != null && !Number(r.titipan) && !Number(r.ada_resep) && !Number(r.ada_isi)).map(baris),
    titipan_tanpa_barang: m.filter((r) => Number(r.titipan) && !Number(r.ada_isi)).map(baris),
    titipan_tanpa_harga: pakaiNama(tt, "nama").map((r) => ({ menu_id: r.id, nama: r.nama, harga_jual: numNull(r.harga_langsung) })),
    bahan_tak_terpakai: tak.sort((p, r) => urutTeks(p.kategori, r.kategori) || urutTeks(p.nama, r.nama)).map((b) => ({ bahan_id: b.id, nama: b.nama, satuan: b.satuan_pakai, kategori: b.kategori })),
    takaran_janggal: pakaiNama(jg, "menu").map((r) => ({ menu_id: r.id, menu: r.menu, bahan: r.bahan, takaran: num(r.takaran), satuan: r.satuan_pakai })),
    harga_janggal: pakaiNama(hj, "nama").map((b) => ({ bahan_id: b.id, nama: b.nama, satuan: b.satuan_pakai, harga_pokok: numNull(b.harga_pokok),
      acuan: b.acuan == null ? null : Math.round(Number(b.acuan) * 1e4) / 1e4, satuan_beli: b.satuan_beli, konversi: numNull(b.konversi) })),
    bahan_terhapus: pakaiNama(th, "menu").map((r) => ({ menu_id: r.id, menu: r.menu, bahan: r.bahan, takaran: num(r.takaran), satuan: r.satuan_pakai, pengganti: r.pengganti ?? null })),
    hari,
  };
}

/** analisis_menu_jam(p) → marketing_internal.analisis_menu_jam */
export async function analisisMenuJam(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  const g = (kk: string) => (objek(p) ? p[kk] : undefined);
  const da = tanggalPg(g("dari")); let sa = tanggalPg(g("sampai"));
  const aturan = await aturanTutupBuku(k);
  const kini = tglOp(new Date(), aturan);
  const bolehHpp = await punyaPeran(k, ["owner", "admin_pusat", "finance", "hrd"]);
  if (!(await penggunaAktif(k)) || !(await punyaPeran(k, ["owner", "admin_pusat", "finance", "hrd", "marketing"]))) throw new GalatRpc("Tidak diizinkan");
  const outlets = await q(k, `SELECT x.id, x.nama FROM outlet x WHERE x.deleted_at IS NULL AND x.tampil_dashboard_pos AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = ?
    AND t.peran IN ('owner','admin_pusat','finance','hrd','marketing') AND (t.outlet_id IS NULL OR t.outlet_id = x.id))`, [k.uid]);
  const ids = outlets.map((x) => String(x.id));
  const daftar = [...outlets].sort((x, y) => urutTeks(x.nama, y.nama)).map((x) => ({ id: x.id, nama: x.nama }));
  const arr = (v: unknown) => { const x = v ?? []; if (!Array.isArray(x)) throw new GalatRpc(objek(x) ? "cannot extract elements from an object" : "cannot extract elements from a scalar"); return x.map((z) => uuidPg(teks(z))!); };
  let pilih: string[] | null = arr(g("outlet_ids"));
  if (pilih.length === 0) pilih = ids.length ? ids : null;
  if (pilih != null && !pilih.every((x) => ids.includes(x))) throw new GalatRpc("Outlet tidak diizinkan");
  if (da == null || sa == null || sa < da || Math.round((Date.parse(sa) - Date.parse(da)) / 864e5) > 399) throw new GalatRpc("Periode tidak valid (maksimal 400 hari)");
  if (sa > kini) sa = kini;
  const menuPilih = arr(g("menu_ids"));
  if (menuPilih.length > 200) throw new GalatRpc("Maksimal 200 menu");
  const kanal = teks(g("kanal")) ?? "";
  const tx = pilih == null ? [] : await q(k, `SELECT t.id, t.outlet_id, t.total, ${tglOpSql("t.created_at", aturan)} tanggal, HOUR(t.created_at + INTERVAL 7 HOUR) jam FROM transaksi t
    WHERE t.outlet_id IN (?) AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ? ${kanal !== "" ? "AND CAST(t.kanal AS BINARY) = CAST(? AS BINARY)" : ""}`,
  [pilih, awalOp(da, aturan), awalOp(tambahHari(sa, 1), aturan), ...(kanal !== "" ? [kanal] : [])]);
  const txm = new Map(tx.map((t) => [String(t.id), t]));
  const items = tx.length ? await q(k, "SELECT x.transaksi_id, x.menu_id, x.nama, x.qty, x.harga, x.hpp_teoritis, x.varian_ids FROM item_transaksi x WHERE x.transaksi_id IN (?)", [[...txm.keys()]]) : [];
  const vid = new Set<string>();
  for (const x of items) for (const v of ((typeof x.varian_ids === "string" ? JSON.parse(x.varian_ids) : x.varian_ids) ?? []) as string[]) vid.add(v);
  const vmap = new Map((vid.size ? await q(k, "SELECT id, grup, nama FROM varian WHERE id IN (?)", [[...vid]]) : []).map((v) => [String(v.id), v]));
  const it = items.map((x) => {
    const t = txm.get(String(x.transaksi_id))!;
    const vs = [...new Set(((typeof x.varian_ids === "string" ? JSON.parse(x.varian_ids) : x.varian_ids) ?? []) as string[])].map((v) => vmap.get(v)).filter(Boolean) as Json[];
    vs.sort((p1, p2) => urutTeks(p1.grup, p2.grup) || urutTeks(p1.nama, p2.nama));
    return { tanggal: tgl(t.tanggal), outlet_id: String(t.outlet_id), menu_id: String(x.menu_id), nama: x.nama as string, qty: num(x.qty), omzet: num(x.qty) * num(x.harga),
      hpp: num(x.hpp_teoritis) * num(x.qty), varian: vs.map((v) => v.nama).join(", "), transaksi_id: String(x.transaksi_id) };
  });
  const mids = [...new Set(it.map((x) => x.menu_id))];
  const info = new Map((mids.length ? await q(k, `SELECT m.id, COALESCE(kk.nama, 'Tanpa kategori') kategori, COALESCE(i.nama, m.nama) induk FROM menu m
    LEFT JOIN kategori_menu kk ON kk.id = m.kategori_id LEFT JOIN menu i ON i.id = m.induk_id WHERE m.id IN (?)`, [mids]) : []).map((r) => [String(r.id), r]));
  const maks = (xs: unknown[]) => xs.reduce<unknown>((s, x) => (x == null ? s : s == null || urutTeks(x, s) > 0 ? x : s), null);
  const menu = mids.map((id) => {
    const xs = it.filter((x) => x.menu_id === id), mi = info.get(id);
    const vq = new Map<string, number>(); for (const x of xs) vq.set(x.varian, (vq.get(x.varian) ?? 0) + x.qty);
    const oq = new Map<string, number>(); for (const x of xs) oq.set(x.outlet_id, (oq.get(x.outlet_id) ?? 0) + x.qty);
    return { menu_id: id, nama: maks(xs.map((x) => x.nama)), kategori: mi?.kategori ?? null, induk: mi?.induk ?? null, qty: xs.reduce((s, x) => s + x.qty, 0),
      omzet: xs.reduce((s, x) => s + x.omzet, 0), hpp: bolehHpp ? xs.reduce((s, x) => s + x.hpp, 0) : null, transaksi: new Set(xs.map((x) => x.transaksi_id)).size,
      varian: [...vq].map(([varian, qty]) => ({ varian, qty })).sort((p1, p2) => p2.qty - p1.qty), per_outlet: Object.fromEntries(oq) };
  }).sort((p1, p2) => p2.qty - p1.qty || urutTeks(p1.nama, p2.nama));
  let harian: Json[] = [];
  if (menuPilih.length) {
    const hm = new Map<string, Json>();
    for (const x of it.filter((z) => menuPilih.includes(z.menu_id))) {
      const kk = `${x.tanggal}|${x.menu_id}|${x.outlet_id}`; const h = hm.get(kk) ?? { tanggal: x.tanggal, menu_id: x.menu_id, outlet_id: x.outlet_id, qty: 0, omzet: 0 };
      h.qty = num(h.qty) + x.qty; h.omzet = num(h.omzet) + x.omzet; hm.set(kk, h);
    }
    harian = [...hm.values()].sort((p1, p2) => (String(p1.tanggal) + p1.menu_id < String(p2.tanggal) + p2.menu_id ? -1 : String(p1.tanggal) + p1.menu_id > String(p2.tanggal) + p2.menu_id ? 1 : 0));
  }
  const grup = (f: (t: Json) => string) => { const m2 = new Map<string, Json[]>(); for (const t of tx) { const kk = f(t); m2.set(kk, [...(m2.get(kk) ?? []), t]); } return m2; };
  const isodow = (d: string) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
  const omz = (xs: Json[]) => xs.reduce((s, t) => s + num(t.total), 0);
  const jam = [...grup((t) => String(t.jam))].map(([j, xs]) => ({ jam: Number(j), transaksi: xs.length, omzet: omz(xs), hari: new Set(xs.map((t) => tgl(t.tanggal))).size })).sort((p1, p2) => p1.jam - p2.jam);
  const hariJam = [...grup((t) => `${isodow(tgl(t.tanggal))}|${t.jam}`)].map(([kk, xs]) => ({ hari: Number(kk.split("|")[0]), jam: Number(kk.split("|")[1]), transaksi: xs.length, omzet: omz(xs) }));
  const tglJam = [...grup((t) => `${tgl(t.tanggal)}|${t.jam}`)].map(([kk, xs]) => ({ tanggal: kk.split("|")[0], jam: Number(kk.split("|")[1]), transaksi: xs.length, omzet: omz(xs) }))
    .sort((p1, p2) => (p1.tanggal < p2.tanggal ? -1 : p1.tanggal > p2.tanggal ? 1 : p1.jam - p2.jam));
  const hariUnik = [...new Set(tx.map((t) => tgl(t.tanggal)))];
  const hm2 = new Map<number, number>(); for (const d of hariUnik) hm2.set(isodow(d), (hm2.get(isodow(d)) ?? 0) + 1);
  return {
    dari: da, sampai: sa, outlets: daftar, hpp: bolehHpp, menu, harian, jam, hari_jam: hariJam, tanggal_jam: tglJam,
    jumlah_hari: hariUnik.length, jumlah_hari_minggu: hm2.size ? Object.fromEntries([...hm2].map(([d, n2]) => [String(d), n2])) : null,
  };
}

/** persediaan_bulanan(p_outlet, p_periode) */
export async function persediaanBulanan(k: Konteks, a: { p_outlet: string; p_periode: string }) {
  if (!((await punyaPeran(k, ["owner", "admin_pusat", "finance", "admin_gudang", "hrd", "manajer_area"])) || (await peranDiOutlet(k, a.p_outlet, ["spv"])))) throw new GalatRpc("Tidak diizinkan");
  const o = a.p_outlet;
  const aw = awalBulan(tanggalPg(a.p_periode)!), ak = bulanDepan(aw);
  const [y, m] = aw.split("-").map(Number); const lalu1 = m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
  const aturan = await aturanTutupBuku(k);
  const ta = awalOp(aw, aturan), tb = awalOp(ak, aturan);
  const lap = await satu(k, "SELECT * FROM laporan_bulanan WHERE outlet_id = ? AND mode = 'asli' AND periode = ? AND deleted_at IS NULL LIMIT 1", [o, aw]);
  const lalu = await satu(k, "SELECT * FROM laporan_bulanan WHERE outlet_id = ? AND mode = 'asli' AND periode = ? AND deleted_at IS NULL LIMIT 1", [o, lalu1]);
  let vAwal: number | null, sAwal: string | null;
  if (lap) { vAwal = bulat(lap.persediaan_awal); sAwal = "laporan terbit"; }
  else if (lalu) { vAwal = bulat(lalu.persediaan_akhir); sAwal = "persediaan akhir laporan bulan lalu"; }
  else {
    vAwal = numNull((await satu(k, "SELECT persediaan_akhir FROM penutupan_bulan WHERE outlet_id = ? AND mode = 'asli' AND periode = ?", [o, lalu1]))?.persediaan_akhir);
    sAwal = vAwal != null ? "penutupan bulan lalu" : null;
    if (vAwal == null) {
      vAwal = numNull((await satu(k, "SELECT total_nilai FROM opname WHERE outlet_id = ? AND mode = 'asli' AND tanggal < ? ORDER BY tanggal DESC, created_at DESC LIMIT 1", [o, aw]))?.total_nilai);
      sAwal = vAwal != null ? "opname terakhir sebelum bulan ini" : "belum ada (lakukan stok awal)";
    }
  }
  let vKir = num((await satu(k, "SELECT COALESCE(SUM(total), 0) t FROM kiriman WHERE outlet_id = ? AND mode = 'asli' AND status = 'diterima' AND diterima_at >= ? AND diterima_at < ?", [o, ta, tb]))?.t);
  const by = await q(k, `SELECT kb.nama, bo.jumlah FROM (SELECT kategori_id, SUM(jumlah) jumlah FROM biaya_outlet WHERE outlet_id = ? AND mode = 'asli' AND deleted_at IS NULL AND tanggal >= ? AND tanggal < ? GROUP BY kategori_id) bo
    JOIN kategori_biaya kb ON kb.id = bo.kategori_id AND kb.grup = 'hpp'`, [o, aw, ak]);
  const vHppBiaya = by.reduce((s, r) => s + num(r.jumlah), 0);
  const rinci = Object.fromEntries(by.map((r) => [String(r.nama), num(r.jumlah)]));
  let vTitip = (await rekapTitipan(k, { p_outlet: o, p_periode: aw }) as Json[]).reduce((s, x) => s + (bigintPg(x.tagihan) ?? 0), 0);
  const rumus = (await satu(k, "SELECT rumus_hpp FROM perusahaan LIMIT 1"))?.rumus_hpp;
  const rj = (typeof rumus === "string" ? JSON.parse(rumus) : rumus) as Json | null;
  const flag = (kk: string) => { const v = rj?.[kk]; if (v == null) return true; const s = String(v).trim().toLowerCase(); return !["f", "false", "n", "no", "off", "0"].includes(s); };
  if (!flag("titipan")) vTitip = 0;
  if (!flag("kiriman_gudang")) vKir = 0;
  let vAkhir = numNull((await satu(k, "SELECT persediaan_akhir FROM penutupan_bulan WHERE outlet_id = ? AND mode = 'asli' AND periode = ?", [o, aw]))?.persediaan_akhir);
  let sAkhir: string | null = vAkhir != null ? "penutupan bulan (Finance)" : null;
  if (vAkhir == null) {
    vAkhir = numNull((await satu(k, "SELECT total_nilai FROM opname WHERE outlet_id = ? AND mode = 'asli' AND tanggal >= ? AND tanggal < ? ORDER BY tanggal DESC, created_at DESC LIMIT 1", [o, aw, ak]))?.total_nilai);
    sAkhir = vAkhir != null ? "opname bulan ini" : null;
  }
  const sistem = (await satu(k, `SELECT ROUND(COALESCE(SUM(GREATEST(COALESCE(s.jumlah, 0) - COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.mode = 'asli' AND m.outlet_id = ? AND m.bahan_id = bh.id AND m.created_at >= ?), 0), 0)
      * COALESCE(NULLIF(CAST(bh.harga_jual_gudang AS DECIMAL(65,30)), 0), bh.harga_beli, 0) / NULLIF(bh.konversi, 0)), 0)) v
    FROM bahan bh LEFT JOIN stok s ON s.bahan_id = bh.id AND s.outlet_id = ? AND s.mode = 'asli' WHERE bh.mode = 'asli' AND bh.deleted_at IS NULL`, [o, tb, o]))!.v;
  if (lap) { vAkhir = bulat(lap.persediaan_akhir); sAkhir = "laporan terbit"; }
  if (vAkhir == null) { vAkhir = num(sistem); sAkhir = "perkiraan stok sistem"; }
  const beli = lap ? Number(lap.pembelian) : vKir + vHppBiaya;
  return {
    periode: aw, laporan_id: lap?.id ?? null, awal: vAwal, sumber_awal: sAwal, pembelian: beli, kiriman_gudang: vKir, pembelian_rincian: rinci,
    tagihan_titipan: lap ? Number(lap.tagihan_titipan) : vTitip, akhir: vAkhir, sumber_akhir: sAkhir, nilai_sistem: num(sistem),
    hpp: (vAwal ?? 0) + (lap ? Number(lap.pembelian) + Number(lap.tagihan_titipan) : vKir + vHppBiaya + vTitip) - (vAkhir ?? 0),
  };
}
