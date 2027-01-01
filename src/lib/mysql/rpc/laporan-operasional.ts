// Port public.laporan_operasional(p_jenis, p_outlet, p_dari, p_sampai, p_mode, p_bahan): laporan POS/stok/pembelian per jenis.
import { aturanTutupBuku, awalOp, GalatRpc, q, satu, selisihHari, tambahHari, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { peranDiOutlet, urutNama, waktuPgJson } from "./umum";

type Json = Record<string, unknown>;
type Arg = { p_jenis: string; p_outlet: string | null; p_dari: string; p_sampai: string; p_mode?: string; p_bahan?: string | null };

const N = (v: unknown) => (v == null ? 0 : Number(v) + 0);
const Nn = (v: unknown) => (v == null ? null : Number(v) + 0);
const tgl = (v: unknown) => (v == null ? null : String(v).slice(0, 10));
const w = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const jsonKol = (v: unknown) => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as Json) : (v as Json));
const teksJson = (v: unknown) => (v == null ? null : typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v));
/** (teks)::int / ::bigint PostgreSQL */
const keInt = (v: unknown, ty = "integer") => {
  const s = teksJson(v);
  if (s == null) return null;
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type ${ty}: "${s}"`);
  return Number(s);
};
/** round(avg(x)) numeric: setengah menjauhi nol, tepat */
const rataBulat = (jumlah: number, n: number) => {
  if (!n) return 0;
  const neg = jumlah < 0, a = Math.abs(jumlah);
  const r = Math.floor((2 * a + n) / (2 * n));
  return neg ? -r : r;
};
/** urutan jsonb_agg: desc numerik (null duluan), asc teks collation (null terakhir) */
const turunAngka = (kunci: string) => (a: Json, b: Json) => {
  const x = a[kunci] as number | null, y = b[kunci] as number | null;
  if (x == null || y == null) return x == null && y == null ? 0 : x == null ? -1 : 1;
  return y - x;
};
const naikTeks = (...kunci: string[]) => (a: Json, b: Json) => {
  for (const k of kunci) {
    const x = a[k], y = b[k];
    if (x == null || y == null) { if (x == null && y == null) continue; return x == null ? 1 : -1; }
    const c = urutNama(String(x), String(y));
    if (c) return c;
  }
  return 0;
};
const naikBiner = (kunci: string, turun = false) => (a: Json, b: Json) => {
  const x = a[kunci] == null ? null : String(a[kunci]), y = b[kunci] == null ? null : String(b[kunci]);
  if (x == null || y == null) return x == null && y == null ? 0 : (x == null ? 1 : -1) * (turun ? -1 : 1);
  return (x < y ? -1 : x > y ? 1 : 0) * (turun ? -1 : 1);
};
const bigintUrut = (rows: Json[], kunci: string) => { for (const r of rows) { const v = r[kunci]; if (v != null && !Number.isInteger(v)) throw new GalatRpc(`invalid input syntax for type bigint: "${v}"`); } };
const NILAI = (b: string) => `COALESCE(NULLIF(${b}.harga_pokok, 0), CAST(${b}.harga_beli AS DECIMAL(65,30)) / NULLIF(${b}.konversi, 0), 0)`;
const STOK_PENJ = ["ringkasan", "harian", "transaksi", "produk", "kategori", "tipe", "metode", "jam", "void", "modifier", "kasir", "stok_keluar", "ikhtisar", "void_orang"];

/** laporan_operasional(...) */
export async function laporanOperasional(k: Konteks, a: Arg) {
  const mode = a.p_mode ?? "asli";
  if (mode !== "asli" && mode !== "simulasi") throw new GalatRpc(`invalid input value for enum mode_data: "${mode}"`);
  const o = a.p_outlet ?? null, dari = a.p_dari, sampai = a.p_sampai, bahan = a.p_bahan ?? null, jenis = a.p_jenis;
  const aturan = await aturanTutupBuku(k);
  const ta = awalOp(dari, aturan), tb = awalOp(tambahHari(sampai, 1), aturan);
  if (sampai < dari) throw new GalatRpc("Tanggal akhir sebelum tanggal awal");
  if (selisihHari(dari, sampai) > 400) throw new GalatRpc("Rentang maksimal 400 hari");
  if (o == null) {
    if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance", "admin_gudang", "hrd"]))) throw new GalatRpc("Tidak diizinkan");
  } else if (!(((await punyaPeran(k, ["owner", "admin_pusat", "finance", "admin_gudang", "manajer_area", "hrd"])) && (await bolehOutlet(k, o))) || (await peranDiOutlet(k, o, ["spv"])))) {
    throw new GalatRpc("Tidak diizinkan");
  }
  if (STOK_PENJ.includes(jenis) && o == null) throw new GalatRpc("Pilih outlet untuk laporan penjualan");
  const T = "t.outlet_id = ? AND t.mode = ? AND t.created_at >= ? AND t.created_at < ?";
  const pT = [o, mode, ta, tb];
  const oNd = "(m.outlet_id <=> ?)";

  if (jenis === "ringkasan" || jenis === "ikhtisar") {
    const t = await satu(k, `SELECT SUM(t.status = 'lunas') n, COALESCE(SUM(IF(t.status = 'lunas', t.subtotal, 0)), 0) kotor, COALESCE(SUM(IF(t.status = 'lunas', t.diskon, 0)), 0) diskon,
      COALESCE(SUM(IF(t.status = 'lunas', t.total, 0)), 0) bersih, COALESCE(SUM(IF(t.status = 'lunas', t.hpp_teoritis, 0)), 0) hpp,
      SUM(t.status = 'void') nvoid, COALESCE(SUM(IF(t.status = 'void', t.total, 0)), 0) nilai_void,
      SUM(t.status = 'lunas' AND t.sumber_penjualan IS NOT NULL) impor FROM transaksi t WHERE ${T}`, pT);
    const lunas = await q(k, `SELECT t.sumber_penjualan sp, (SELECT SUM(i.qty) FROM item_transaksi i WHERE i.transaksi_id = t.id) iq FROM transaksi t WHERE ${T} AND t.status = 'lunas'`, pT);
    let item: number | null = null;
    for (const r of lunas) { const v = keInt(jsonKol(r.sp)?.qty) ?? Nn(r.iq); if (v != null) item = (item ?? 0) + v; }
    const b = await satu(k, `SELECT COALESCE(SUM(bo.jumlah), 0) j, COALESCE(SUM(IF(kb.grup = 'hpp', bo.jumlah, 0)), 0) hb FROM biaya_outlet bo JOIN kategori_biaya kb ON kb.id = bo.kategori_id
      WHERE bo.outlet_id = ? AND bo.mode = ? AND bo.deleted_at IS NULL AND bo.tanggal BETWEEN ? AND ?`, [o, mode, dari, sampai]);
    const n = N(t?.n), bersih = N(t?.bersih), hpp = N(t?.hpp);
    return [{
      transaksi: n, kotor: N(t?.kotor), diskon: N(t?.diskon), bersih, hpp, laba_kotor: bersih - hpp, rata: rataBulat(bersih, n), item: item ?? 0,
      void: N(t?.nvoid), nilai_void: N(t?.nilai_void), pengeluaran: N(b?.j), laba_bersih_kas: bersih - hpp - (N(b?.j) - N(b?.hb)),
      impor_tanpa_rincian: N(t?.impor), hari: selisihHari(dari, sampai) + 1,
    }];
  }

  if (jenis === "harian") {
    const rows = await q(k, `SELECT t.created_at, t.subtotal, t.diskon, t.total, t.hpp_teoritis, t.sumber_penjualan IS NOT NULL impor FROM transaksi t WHERE ${T} AND t.status = 'lunas'`, pT);
    const out: Json[] = [];
    for (let d = dari; d <= sampai; d = tambahHari(d, 1)) {
      const a0 = awalOp(d, aturan), a1 = awalOp(tambahHari(d, 1), aturan);
      const x = rows.filter((r) => String(r.created_at) >= a0 && String(r.created_at) < a1);
      const s = (f: string) => x.reduce((z, r) => z + N(r[f]), 0);
      const bersih = s("total"), hpp = s("hpp_teoritis");
      out.push({ tanggal: d, transaksi: x.length, kotor: s("subtotal"), diskon: s("diskon"), bersih, hpp, laba_kotor: bersih - hpp, impor_tanpa_rincian: x.filter((r) => Number(r.impor)).length, rata: rataBulat(bersih, x.length) });
    }
    return out;
  }

  if (jenis === "transaksi" || jenis === "void") {
    const rows = await q(k, `SELECT t.*, s.nama_kasir, (SELECT nama FROM outlet WHERE id = t.outlet_id) outlet_nama, (SELECT nama FROM pengguna WHERE id = t.void_oleh) void_nama_p,
        (SELECT COALESCE(SUM(p.nominal), 0) FROM pembayaran p WHERE p.transaksi_id = t.id) dibayar, (SELECT COALESCE(SUM(i.qty), 0) FROM item_transaksi i WHERE i.transaksi_id = t.id) iq
      FROM transaksi t LEFT JOIN sesi_kas s ON s.id = t.sesi_kas_id WHERE ${T}${jenis === "void" ? " AND t.status = 'void'" : ""}`, pT);
    const ids = rows.map((r) => r.id);
    const items = ids.length ? await q(k, "SELECT transaksi_id, qty, nama FROM item_transaksi WHERE transaksi_id IN (?) ORDER BY transaksi_id, id", [ids]) : [];
    const metode = ids.length ? await q(k, "SELECT DISTINCT transaksi_id, CAST(metode AS CHAR) metode FROM pembayaran WHERE transaksi_id IN (?)", [ids]) : [];
    const out = rows.map((t) => {
      const sp = jsonKol(t.sumber_penjualan);
      const its = items.filter((i) => i.transaksi_id === t.id);
      const mts = metode.filter((m) => m.transaksi_id === t.id).map((m) => String(m.metode)).sort(urutNama);
      const wib = new Date(new Date(String(t.created_at).replace(" ", "T") + "Z").getTime() + 7 * 3600e3).toISOString();
      const dibayar = N(t.dibayar);
      const ct = String(t.created_at).replace(/\.?0+$/, "");
      return {
        id: t.id, waktu: w(t.created_at), nomor: t.nomor, dihapus_alasan: t.dihapus_alasan ?? null, dihapus_at: w(t.dihapus_at),
        kanal: sp == null ? t.kanal : null, tipe: sp == null ? t.tipe : null, kasir: t.nama_kasir ?? null, pelanggan: t.pelanggan ?? null,
        item: teksJson(sp?.products) ?? (its.length ? its.map((i) => `${i.qty}x ${i.nama}`).join(", ") : null), outlet: t.outlet_nama ?? null,
        ref: teksJson(sp?.ref) ?? `POS-${wib.slice(8, 10)}${wib.slice(5, 7)}${wib.slice(2, 4)}-${t.nomor}`, nomor_sumber: teksJson(sp?.no),
        qty: keInt(sp?.qty) ?? N(t.iq), pajak: keInt(sp?.pajak, "bigint") ?? 0, service_charge: keInt(sp?.service_charge, "bigint") ?? 0, penyesuaian: keInt(sp?.penyesuaian, "bigint") ?? 0,
        dibayar, terakhir_dibayar: t.status === "lunas" ? (sp != null ? wib.slice(0, 10) : `${ct.includes(".") ? ct : String(t.created_at).slice(0, 19)}+00`) : null,
        sisa: Math.max(N(t.total) - dibayar, 0), sumber: teksJson(sp?.file), metode_sumber: teksJson(sp?.method), subtotal: N(t.subtotal), diskon: N(t.diskon), total: N(t.total),
        metode: mts.length ? mts.join(" + ") : null, status: t.status, alasan: t.void_alasan ?? null, void_oleh: t.void_nama ?? t.void_nama_p ?? null, kategori: t.void_kategori ?? null, void_at: w(t.void_at),
      } as Json;
    });
    return out.sort(naikBiner("waktu", true));
  }

  if (jenis === "void_orang") {
    const rows = await q(k, `SELECT COALESCE(t.void_nama, (SELECT nama FROM pengguna WHERE id = t.void_oleh), '-') nm, t.void_nama, t.total, t.void_at, t.void_kategori FROM transaksi t WHERE ${T} AND t.status = 'void'`, pT);
    const grup = new Map<string, Json[]>();
    for (const r of rows) { const kk = JSON.stringify([r.nm, r.void_nama ?? null]); grup.set(kk, [...(grup.get(kk) ?? []), r]); }
    const out: Json[] = [];
    for (const g of grup.values()) {
      const kat = new Map<string, number>();
      for (const r of rows) if ((r.void_nama ?? "") === (g[0].void_nama ?? "") && r.void_kategori != null) kat.set(String(r.void_kategori), (kat.get(String(r.void_kategori)) ?? 0) + 1);
      const utama = [...kat.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
      const maks = g.map((r) => r.void_at).filter((v) => v != null).map(String).sort().pop();
      out.push({ nama: g[0].nm, jumlah: g.length, nilai: g.reduce((z, r) => z + N(r.total), 0), alasan_utama: utama, terakhir: w(maks) });
    }
    return out.sort(turunAngka("nilai"));
  }

  if (jenis === "produk" || jenis === "kategori") {
    const rows = await q(k, `SELECT COALESCE(m.nama, i.nama) menu, km.nama kategori, SUM(i.qty) qty, SUM(i.qty * i.harga) kotor, SUM(i.qty * i.hpp_teoritis) hpp, SUM(i.qty * (i.harga - i.hpp_teoritis)) laba
      FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id LEFT JOIN menu m ON m.id = i.menu_id LEFT JOIN kategori_menu km ON km.id = m.kategori_id
      WHERE ${T} AND t.status = 'lunas' GROUP BY ${jenis === "produk" ? "COALESCE(m.nama, i.nama) COLLATE utf8mb4_bin, km.nama COLLATE utf8mb4_bin" : "km.nama COLLATE utf8mb4_bin"}`, pT);
    const out = rows.map((r) => jenis === "produk"
      ? { menu: r.menu, kategori: r.kategori ?? null, qty: Nn(r.qty), kotor: Nn(r.kotor), hpp: Nn(r.hpp), laba: Nn(r.laba) }
      : { kategori: r.kategori ?? "Tanpa kategori", qty: Nn(r.qty), kotor: Nn(r.kotor), hpp: Nn(r.hpp), laba: Nn(r.laba) });
    return out.sort(turunAngka("kotor"));
  }

  if (jenis === "tipe") {
    // PG: ekspresi sumber_penjualan tidak ada di GROUP BY → selalu galat saat perencanaan (bug produksi, dicerminkan)
    throw new GalatRpc('column "t.sumber_penjualan" must appear in the GROUP BY clause or be used in an aggregate function');
  }

  if (jenis === "metode") {
    const rows = await q(k, `SELECT CAST(p.metode AS CHAR) metode, COUNT(DISTINCT t.id) n, SUM(p.nominal) nominal FROM pembayaran p JOIN transaksi t ON t.id = p.transaksi_id
      WHERE ${T} AND t.status = 'lunas' GROUP BY p.metode`, pT);
    return rows.map((r) => ({ metode: r.metode, transaksi: N(r.n), nominal: Nn(r.nominal) }) as Json).sort(turunAngka("nominal"));
  }

  if (jenis === "jam") {
    const rows = await q(k, `SELECT HOUR(t.created_at + INTERVAL 7 HOUR) h, COUNT(*) n, SUM(t.total) bersih, SUM(t.sumber_penjualan IS NOT NULL) impor FROM transaksi t
      WHERE ${T} AND t.status = 'lunas' GROUP BY h`, pT);
    return Array.from({ length: 24 }, (_, h) => {
      const r = rows.find((x) => Number(x.h) === h);
      const n = N(r?.n), b = N(r?.bersih);
      return { jam: h, transaksi: n, bersih: b, impor_tanpa_rincian: N(r?.impor), rata: rataBulat(b, n) };
    });
  }

  if (jenis === "modifier") {
    const items = await q(k, `SELECT i.qty, i.varian_ids FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id WHERE ${T} AND t.status = 'lunas' AND i.varian_ids IS NOT NULL`, pT);
    const vids = new Set<string>();
    const arr = items.map((i) => ({ qty: N(i.qty), ids: ((typeof i.varian_ids === "string" ? JSON.parse(i.varian_ids) : i.varian_ids) ?? []) as string[] }));
    for (const x of arr) for (const v of x.ids) vids.add(v);
    const vs = vids.size ? await q(k, "SELECT id, grup, nama, tambahan_harga FROM varian WHERE id IN (?)", [[...vids]]) : [];
    const g = new Map<string, Json>();
    for (const x of arr) for (const v of vs) {
      const c = x.ids.filter((z) => z === v.id).length;
      if (!c) continue;
      const kk = JSON.stringify([v.grup ?? null, v.nama ?? null]);
      const e = g.get(kk) ?? { grup: v.grup ?? null, varian: v.nama ?? null, qty: 0, tambahan: 0 };
      (e.qty as number) += x.qty * c; e.tambahan = (e.tambahan as number) + x.qty * N(v.tambahan_harga) * c;
      if (v.tambahan_harga == null) e.tambahan = null;
      g.set(kk, e);
    }
    return [...g.values()].sort(turunAngka("qty"));
  }

  if (jenis === "kasir") {
    const rows = await q(k, `SELECT s.kasir_id, s.nama_kasir, COUNT(DISTINCT s.id) shift, COUNT(IF(t.status = 'lunas', t.id, NULL)) n, COALESCE(SUM(IF(t.status = 'lunas', t.total, NULL)), 0) bersih,
        COUNT(IF(t.status = 'void', t.id, NULL)) nvoid,
        (SELECT COALESCE(SUM(s2.selisih), 0) FROM sesi_kas s2 WHERE s2.outlet_id = ? AND s2.mode = ? AND s2.kasir_id = s.kasir_id AND s2.dibuka_at >= ? AND s2.dibuka_at < ?) selisih
      FROM sesi_kas s LEFT JOIN transaksi t ON t.sesi_kas_id = s.id WHERE s.outlet_id = ? AND s.mode = ? AND s.dibuka_at >= ? AND s.dibuka_at < ? GROUP BY s.kasir_id, s.nama_kasir COLLATE utf8mb4_bin`, [...pT, ...pT]);
    return rows.map((r) => ({ kasir: r.nama_kasir ?? "-", shift: N(r.shift), transaksi: N(r.n), bersih: N(r.bersih), void: N(r.nvoid), selisih: N(r.selisih) }) as Json).sort(turunAngka("bersih"));
  }

  if (jenis === "stok_keluar") {
    const rows = await q(k, `SELECT b.nama, b.kategori, b.satuan_pakai, -SUM(m.jumlah) j, ROUND(-SUM(m.jumlah) * ${NILAI("b")}) nilai FROM mutasi_stok m JOIN bahan b ON b.id = m.bahan_id
      WHERE m.outlet_id = ? AND m.mode = ? AND m.jenis IN ('pemakaian','void') AND m.created_at >= ? AND m.created_at < ? GROUP BY b.id`, pT);
    return rows.map((r) => ({ bahan: r.nama, kategori: r.kategori ?? null, satuan: r.satuan_pakai ?? null, jumlah: Nn(r.j), nilai: Nn(r.nilai) }) as Json).sort(naikTeks("bahan"));
  }

  const STOK = `COALESCE((SELECT s.jumlah FROM stok s WHERE s.bahan_id = b.id AND s.mode = ? AND (s.outlet_id <=> ?)), 0)
    - COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ?), 0)`;
  if (jenis === "persediaan" || jenis === "stok_rendah") {
    const rows = await q(k, `SELECT * FROM (SELECT b.nama, b.kategori, b.satuan_pakai, b.stok_min, ${STOK} stok, ROUND(${NILAI("b")}) harga, ${NILAI("b")} nb FROM bahan b
      WHERE b.mode = 'asli' AND b.deleted_at IS NULL) x ${jenis === "stok_rendah" ? "WHERE x.stok < COALESCE(x.stok_min, 0)" : ""}`, [mode, o, mode, o, tb]);
    const out: Json[] = [];
    for (const r of rows) {
      const nilai = (await satu(k, "SELECT ROUND(CAST(? AS DECIMAL(65,10)) * CAST(? AS DECIMAL(65,30))) v", [r.stok, r.nb]))!.v;
      const st = Number(r.stok);
      out.push({ bahan: r.nama, kategori: r.kategori ?? null, satuan: r.satuan_pakai ?? null, stok: st + 0, stok_min: Nn(r.stok_min), harga: Nn(r.harga), nilai: Nn(nilai),
        status: st <= 0 ? "habis" : st < N(r.stok_min) ? "menipis" : "aman" });
    }
    return out.sort(naikTeks("kategori", "bahan"));
  }

  if (jenis === "mutasi_persediaan") {
    const rows = await q(k, `SELECT b.nama, b.kategori, b.satuan_pakai, ${NILAI("b")} nb, ${STOK} akhir,
        (SELECT COALESCE(SUM(m.jumlah), 0) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ?) gerak,
        (SELECT COALESCE(SUM(IF(m.jenis IN ('pembelian','kiriman_masuk','transfer_masuk','kiriman_batal'), m.jumlah, NULL)), 0) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ?) masuk,
        (SELECT COALESCE(-SUM(IF(m.jenis IN ('pemakaian','void','marketing'), m.jumlah, NULL)), 0) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ?) pakai,
        (SELECT COALESCE(-SUM(IF(m.jenis = 'waste', m.jumlah, NULL)), 0) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ?) waste,
        (SELECT COALESCE(-SUM(IF(m.jenis IN ('transfer_keluar','kiriman_keluar'), m.jumlah, NULL)), 0) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ?) transfer,
        (SELECT COALESCE(SUM(IF(m.jenis IN ('opname','koreksi'), m.jumlah, NULL)), 0) FROM mutasi_stok m WHERE m.bahan_id = b.id AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ?) sesuai
      FROM bahan b WHERE b.mode = 'asli' AND b.deleted_at IS NULL`, [mode, o, mode, o, tb, ...Array(6).fill([mode, o, ta, tb]).flat()]);
    const out: Json[] = [];
    for (const r of rows) {
      const v = (await satu(k, "SELECT CAST(? AS DECIMAL(65,10)) - CAST(? AS DECIMAL(65,10)) awal, ROUND(CAST(? AS DECIMAL(65,10)) * CAST(? AS DECIMAL(65,30))) nilai", [r.akhir, r.gerak, r.akhir, r.nb]))!;
      out.push({ bahan: r.nama, kategori: r.kategori ?? null, satuan: r.satuan_pakai ?? null, awal: Nn(v.awal), masuk: Nn(r.masuk), pemakaian: Nn(r.pakai), waste: Nn(r.waste),
        transfer: Nn(r.transfer), penyesuaian: Nn(r.sesuai), akhir: Nn(r.akhir), nilai_akhir: Nn(v.nilai) });
    }
    return out.sort(naikTeks("kategori", "bahan"));
  }

  if (jenis === "mutasi_barang") {
    const rows = await q(k, `SELECT m.created_at, b.nama, b.satuan_pakai, m.jenis, m.jumlah, m.keterangan, u.nama oleh FROM mutasi_stok m JOIN bahan b ON b.id = m.bahan_id LEFT JOIN pengguna u ON u.id = m.dibuat_oleh
      WHERE m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ? ${bahan != null ? "AND m.bahan_id = ?" : ""} ORDER BY m.created_at DESC LIMIT 5000`, [mode, o, ta, tb, ...(bahan != null ? [bahan] : [])]);
    return rows.map((r) => ({ waktu: w(r.created_at), bahan: r.nama, satuan: r.satuan_pakai ?? null, jenis: r.jenis, masuk: Math.max(Number(r.jumlah), 0), keluar: Math.max(-Number(r.jumlah), 0),
      keterangan: r.keterangan ?? null, oleh: r.oleh ?? null }) as Json);
  }

  if (jenis === "kartu_stok") {
    if (bahan == null) return [];
    const awal = (await satu(k, `SELECT COALESCE((SELECT s.jumlah FROM stok s WHERE s.bahan_id = ? AND s.mode = ? AND (s.outlet_id <=> ?)), 0)
      - COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.bahan_id = ? AND m.mode = ? AND ${oNd} AND m.created_at >= ?), 0) v`, [bahan, mode, o, bahan, mode, o, ta]))!.v;
    const g = await q(k, `SELECT m.created_at, m.jenis, m.keterangan, u.nama oleh, m.jumlah, CAST(? AS DECIMAL(65,10)) + SUM(m.jumlah) OVER (ORDER BY m.created_at, m.id) saldo
      FROM mutasi_stok m LEFT JOIN pengguna u ON u.id = m.dibuat_oleh WHERE m.bahan_id = ? AND m.mode = ? AND ${oNd} AND m.created_at >= ? AND m.created_at < ? ORDER BY m.created_at, m.id`, [awal, bahan, mode, o, ta, tb]);
    return [{ waktu: w(ta), jenis: "saldo_awal", keterangan: "Saldo awal", masuk: null, keluar: null, saldo: Nn(awal) },
      ...g.map((r) => ({ waktu: w(r.created_at), jenis: r.jenis, keterangan: r.keterangan ?? null, oleh: r.oleh ?? null, masuk: Math.max(Number(r.jumlah), 0), keluar: Math.max(-Number(r.jumlah), 0), saldo: Nn(r.saldo) }))];
  }

  if (jenis === "produk_menu") {
    const rows = await q(k, `SELECT m.nama, km.nama kategori, m.harga_langsung, m.harga_ojol, m.aktif, m.titipan,
        IF(m.titipan, COALESCE(m.harga_titip, 0), COALESCE((SELECT ROUND(SUM(rs.takaran * bh.harga_pokok)) FROM resep rs JOIN bahan bh ON bh.id = rs.bahan_id WHERE rs.menu_id = m.id AND rs.deleted_at IS NULL AND rs.varian_id IS NULL), 0)) hpp
      FROM menu m LEFT JOIN kategori_menu km ON km.id = m.kategori_id WHERE m.mode = 'asli' AND m.deleted_at IS NULL`);
    return rows.map((r) => {
      const h = Nn(r.harga_langsung), hpp = N(r.hpp);
      let margin: number | null = null;
      if (h != null && h > 0) { const x = 1000 * (h - hpp), neg = x < 0, r10 = Math.floor((2 * Math.abs(x) + h) / (2 * h)); margin = (neg ? -r10 : r10) / 10; }
      return { menu: r.nama, kategori: r.kategori ?? null, harga: h, harga_ojol: Nn(r.harga_ojol), hpp, margin, aktif: r.aktif == null ? null : Boolean(Number(r.aktif)), titipan: r.titipan == null ? null : Boolean(Number(r.titipan)) } as Json;
    }).sort(naikTeks("kategori", "menu"));
  }

  if (jenis === "pembelian" || jenis === "pembelian_bahan" || jenis === "pembelian_supplier") {
    if (o != null) throw new GalatRpc('Pembelian supplier dicatat di gudang pusat — pilih "Gudang Pusat"');
    if (jenis === "pembelian") {
      const rows = await q(k, `SELECT p.id, p.tanggal, p.nomor, s.nama supplier, p.no_faktur, p.status, p.total FROM pembelian p LEFT JOIN supplier s ON s.id = p.supplier_id
        WHERE p.mode = ? AND p.deleted_at IS NULL AND p.tanggal BETWEEN ? AND ?`, [mode, dari, sampai]);
      const ids = rows.map((r) => r.id);
      const its = ids.length ? await q(k, "SELECT pembelian_id, nama, qty, satuan FROM item_pembelian WHERE pembelian_id IN (?) ORDER BY pembelian_id, id", [ids]) : [];
      const qtyTeks = (v: unknown) => String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
      return rows.map((r) => {
        const x = its.filter((i) => i.pembelian_id === r.id).filter((i) => i.nama != null && i.qty != null);
        return { tanggal: tgl(r.tanggal), nomor: r.nomor ?? null, supplier: r.supplier ?? null, faktur: r.no_faktur ?? null, status: r.status ?? null,
          item: x.length ? x.map((i) => `${i.nama} ${qtyTeks(i.qty)} ${i.satuan ?? ""}`).join(", ") : null, total: Nn(r.total) } as Json;
      }).sort(naikBiner("tanggal", true));
    }
    if (jenis === "pembelian_bahan") {
      const rows = await q(k, `SELECT i.nama, i.satuan, SUM(i.qty) qty, SUM(i.qty * i.harga) total, ROUND(SUM(i.qty * i.harga) / NULLIF(SUM(i.qty), 0)) rata, COUNT(DISTINCT p.id) faktur
        FROM item_pembelian i JOIN pembelian p ON p.id = i.pembelian_id WHERE p.mode = ? AND p.deleted_at IS NULL AND p.status <> 'batal' AND p.tanggal BETWEEN ? AND ?
        GROUP BY i.nama COLLATE utf8mb4_bin, i.satuan COLLATE utf8mb4_bin`, [mode, dari, sampai]);
      const out = rows.map((r) => ({ bahan: r.nama ?? null, satuan: r.satuan ?? null, qty: Nn(r.qty), total: Nn(r.total), harga_rata: Nn(r.rata), faktur: N(r.faktur) }) as Json);
      bigintUrut(out, "total");
      return out.sort(turunAngka("total"));
    }
    const rows = await q(k, `SELECT COALESCE(s.nama, '-') supplier, COUNT(*) n, SUM(p.total) total FROM pembelian p LEFT JOIN supplier s ON s.id = p.supplier_id
      WHERE p.mode = ? AND p.deleted_at IS NULL AND p.status <> 'batal' AND p.tanggal BETWEEN ? AND ? GROUP BY s.nama COLLATE utf8mb4_bin`, [mode, dari, sampai]);
    return rows.map((r) => ({ supplier: r.supplier, faktur: N(r.n), total: Nn(r.total) }) as Json).sort(turunAngka("total"));
  }

  if (jenis === "kiriman") {
    const rows = await q(k, `SELECT k.tanggal, k.nomor, o.nama outlet, k.status, k.nama_penerima, (SELECT COUNT(*) FROM item_kiriman i WHERE i.kiriman_id = k.id) n, k.total
      FROM kiriman k JOIN outlet o ON o.id = k.outlet_id WHERE k.mode = ? AND k.deleted_at IS NULL AND k.tanggal BETWEEN ? AND ? ${o != null ? "AND k.outlet_id = ?" : ""}`, [mode, dari, sampai, ...(o != null ? [o] : [])]);
    return rows.map((r) => ({ tanggal: tgl(r.tanggal), nomor: r.nomor ?? null, outlet: r.outlet, status: r.status, penerima: r.nama_penerima ?? null, item: N(r.n), total: Nn(r.total) }) as Json).sort(naikBiner("tanggal", true));
  }

  if (["pengeluaran", "pengeluaran_kategori", "pendapatan_lain", "marketing_produk"].includes(jenis)) {
    if (o == null) throw new GalatRpc("Pilih outlet");
    const BO = "bo.outlet_id = ? AND bo.mode = ? AND bo.deleted_at IS NULL AND bo.tanggal BETWEEN ? AND ?";
    const pB = [o, mode, dari, sampai];
    if (jenis === "pengeluaran") {
      const rows = await q(k, `SELECT bo.tanggal, kb.nama kategori, kb.grup, bo.keterangan, bo.sumber, u.nama oleh, bo.jumlah FROM biaya_outlet bo JOIN kategori_biaya kb ON kb.id = bo.kategori_id
        LEFT JOIN pengguna u ON u.id = bo.dibuat_oleh WHERE ${BO}`, pB);
      return rows.map((r) => ({ tanggal: tgl(r.tanggal), kategori: r.kategori, grup: r.grup ?? null, keterangan: r.keterangan ?? null, sumber: r.sumber ?? null, oleh: r.oleh ?? null, jumlah: Nn(r.jumlah) }) as Json).sort(naikBiner("tanggal", true));
    }
    if (jenis === "pengeluaran_kategori") {
      const rows = await q(k, `SELECT kb.nama kategori, kb.grup, COUNT(*) n, COALESCE(SUM(IF(bo.sumber = 'laci', bo.jumlah, NULL)), 0) laci, COALESCE(SUM(IF(bo.sumber = 'pusat', bo.jumlah, NULL)), 0) pusat, SUM(bo.jumlah) jumlah
        FROM biaya_outlet bo JOIN kategori_biaya kb ON kb.id = bo.kategori_id WHERE ${BO} GROUP BY kb.nama COLLATE utf8mb4_bin, kb.grup`, pB);
      return rows.map((r) => ({ kategori: r.kategori, grup: r.grup ?? null, catatan: N(r.n), laci: N(r.laci), pusat: N(r.pusat), jumlah: Nn(r.jumlah) }) as Json).sort(turunAngka("jumlah"));
    }
    if (jenis === "pendapatan_lain") {
      const rows = await q(k, `SELECT pm.tanggal, pm.kanal, pm.jenis, pm.keterangan, pm.nama_pembuat, pm.jumlah FROM penjualan_manual pm
        WHERE pm.outlet_id = ? AND pm.mode = ? AND pm.deleted_at IS NULL AND pm.tanggal BETWEEN ? AND ?`, pB);
      return rows.map((r) => ({ tanggal: tgl(r.tanggal), kanal: r.kanal ?? null, jenis: r.jenis ?? null, keterangan: r.keterangan ?? null, oleh: r.nama_pembuat ?? null, jumlah: Nn(r.jumlah) }) as Json).sort(naikBiner("tanggal", true));
    }
    const rows = await q(k, `SELECT pk.tanggal, pk.jenis, pk.penerima, pk.items, pk.nama_pembuat, pk.nilai_jual, pk.total_hpp FROM produk_keluar pk
      WHERE pk.outlet_id = ? AND pk.mode = ? AND pk.deleted_at IS NULL AND pk.tanggal BETWEEN ? AND ?`, pB);
    return rows.map((r) => {
      const its = ((typeof r.items === "string" ? JSON.parse(r.items) : r.items) ?? []) as Json[];
      const bag = its.map((e) => (e?.qty == null || e?.nama == null ? null : `${teksJson(e.qty)}x ${teksJson(e.nama)}`)).filter((x) => x != null);
      return { tanggal: tgl(r.tanggal), jenis: r.jenis ?? null, penerima: r.penerima ?? null, item: bag.length ? bag.join(", ") : null, oleh: r.nama_pembuat ?? null, nilai_jual: Nn(r.nilai_jual), hpp: Nn(r.total_hpp) } as Json;
    }).sort(naikBiner("tanggal", true));
  }
  throw new GalatRpc(`Jenis laporan tidak dikenal: ${jenis}`);
}
