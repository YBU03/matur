// M2 (baca): omzet_hari_ini, ringkasan_penjualan — port dari fungsi PostgreSQL (definisi produksi).
// Keduanya bukan SECURITY DEFINER → tunduk RLS pemanggil → semua tabel lewat aman().
import { aman, aturanTutupBuku, awalOp, n, q, satu, sekarangMysql, tambahHari, tglOp, waktuPg, WIB_JAM, type Konteks } from "./dasar";

export async function omzetHariIni(k: Konteks, a: { p_outlet?: string | null; p_mode?: "asli" | "simulasi" }, sekarang = new Date()) {
  const outlet = a.p_outlet ?? null, mode = a.p_mode ?? "asli";
  const tb = await aturanTutupBuku(k);
  const hari = tglOp(sekarang, tb), awal = awalOp(hari, tb), kini = sekarangMysql(sekarang);
  const T = aman("transaksi"), O = aman("outlet");
  const cte = `WITH t AS (
    SELECT tr.outlet_id, tr.total, tr.created_at, tr.created_at >= :awal AS kini FROM ${T} tr
    WHERE tr.status = 'lunas' AND tr.mode = :mode AND (:outlet IS NULL OR tr.outlet_id = :outlet)
      AND (:outlet IS NOT NULL OR EXISTS (SELECT 1 FROM ${O} od WHERE od.id = tr.outlet_id AND od.tampil_dashboard_pos))
      AND tr.created_at >= :awal - INTERVAL 1 DAY AND tr.created_at <= :kini
      AND (tr.created_at >= :awal OR tr.created_at <= :kini - INTERVAL 1 DAY))`;
  const p = { awal, mode, outlet, kini };
  const kpi = (await satu(k, `${cte} SELECT COALESCE(SUM(IF(kini,total,0)),0) omzet, SUM(kini) trx, MAX(IF(kini,created_at,NULL)) terakhir,
    COALESCE(SUM(IF(kini,0,total)),0) kemarin_omzet, SUM(NOT kini) kemarin_trx FROM t`, p))!;
  const outlets = await q(k, `${cte} SELECT t.outlet_id, o.nama, SUM(t.total) omzet, COUNT(*) trx FROM t JOIN ${O} o ON o.id = t.outlet_id WHERE t.kini GROUP BY t.outlet_id, o.nama ORDER BY omzet DESC, t.outlet_id`, p);
  const jam = await q(k, `${cte} SELECT HOUR(created_at + INTERVAL ${WIB_JAM} HOUR) jam, COUNT(*) trx FROM t WHERE kini GROUP BY jam ORDER BY (jam + 24 - :tb) % 24`, { ...p, tb: tb.jam });
  return {
    hari, sekarang: waktuPg(kini),
    omzet: n(kpi.omzet), trx: n(kpi.trx), terakhir: waktuPg(kpi.terakhir), kemarin_omzet: n(kpi.kemarin_omzet), kemarin_trx: n(kpi.kemarin_trx),
    outlet: outlets.map((o) => ({ outlet_id: o.outlet_id, nama: o.nama, omzet: n(o.omzet), trx: n(o.trx) })),
    jam: jam.map((j) => ({ jam: n(j.jam), trx: n(j.trx) })),
  };
}

export async function ringkasanPenjualan(k: Konteks, a: { p_outlet: string | null; p_dari: string; p_sampai: string; p_mode?: "asli" | "simulasi" }) {
  const tb = await aturanTutupBuku(k);
  const p = { outlet: a.p_outlet ?? null, mode: a.p_mode ?? "asli", dari: awalOp(a.p_dari, tb), sampai: awalOp(tambahHari(a.p_sampai, 1), tb), tb: tb.jam };
  const T = aman("transaksi"), O = aman("outlet"), I = aman("item_transaksi"), M = aman("menu"), K = aman("kategori_menu"), S = aman("sesi_kas");
  const cte = `WITH t AS (
    SELECT t.id, t.outlet_id, t.total, t.hpp_teoritis, t.diskon, t.kanal, (t.sumber_penjualan IS NOT NULL) diimpor, t.created_at + INTERVAL ${WIB_JAM} HOUR lokal
    FROM ${T} t WHERE t.status = 'lunas' AND t.mode = :mode AND (:outlet IS NULL OR t.outlet_id = :outlet)
      AND (:outlet IS NOT NULL OR EXISTS (SELECT 1 FROM ${O} od WHERE od.id = t.outlet_id AND od.tampil_dashboard_pos))
      AND t.created_at >= :dari AND t.created_at < :sampai)`;
  const kpi = (await satu(k, `${cte} SELECT COALESCE(SUM(total),0) omzet, COUNT(*) trx, SUM(diimpor) impor, COALESCE(SUM(hpp_teoritis),0) hpp, COALESCE(SUM(diskon),0) diskon FROM t`, p))!;
  // PostgreSQL: jsonb_agg tanpa ORDER untuk 'jam'; urutan diseragamkan oleh pembanding (dow, jam)
  const [harian, kanal, jam, menu, kategori, outlet, shift] = await Promise.all([
    q(k, `${cte} SELECT DATE_FORMAT(DATE(lokal - INTERVAL :tb HOUR), '%Y-%m-%d') tgl, outlet_id, SUM(total) omzet, COUNT(*) trx FROM t GROUP BY tgl, outlet_id ORDER BY tgl`, p),
    q(k, `${cte} SELECT kanal, SUM(total) omzet, COUNT(*) trx FROM t GROUP BY kanal ORDER BY omzet DESC`, p),
    q(k, `${cte} SELECT WEEKDAY(lokal - INTERVAL :tb HOUR) + 1 dow, HOUR(lokal) jam, COUNT(*) trx FROM t GROUP BY dow, jam`, p),
    q(k, `${cte} SELECT m.nama, SUM(i.qty) qty, SUM(i.qty * i.harga) omzet FROM t JOIN ${I} i ON i.transaksi_id = t.id JOIN ${M} m ON m.id = i.menu_id GROUP BY m.id, m.nama ORDER BY qty DESC`, p),
    q(k, `${cte} SELECT COALESCE(kt.nama, 'Tanpa kategori') nama, SUM(i.qty) qty, SUM(i.qty * i.harga) omzet FROM t JOIN ${I} i ON i.transaksi_id = t.id JOIN ${M} m ON m.id = i.menu_id LEFT JOIN ${K} kt ON kt.id = m.kategori_id GROUP BY 1 ORDER BY omzet DESC`, p),
    q(k, `${cte} SELECT t.outlet_id, o.nama, SUM(t.total) omzet, COUNT(*) trx, SUM(t.hpp_teoritis) hpp FROM t JOIN ${O} o ON o.id = t.outlet_id GROUP BY t.outlet_id, o.nama ORDER BY omzet DESC`, p),
    satu(k, `SELECT COUNT(*) n FROM ${S} s WHERE s.ditutup_at IS NULL AND s.mode = :mode AND (:outlet IS NULL OR s.outlet_id = :outlet)
      AND (:outlet IS NOT NULL OR EXISTS (SELECT 1 FROM ${O} od WHERE od.id = s.outlet_id AND od.tampil_dashboard_pos))`, p),
  ]);
  return {
    kpi: { omzet: n(kpi.omzet), trx: n(kpi.trx), impor_tanpa_rincian: n(kpi.impor), hpp: n(kpi.hpp), diskon: n(kpi.diskon) },
    harian: harian.map((x) => ({ tgl: x.tgl, outlet_id: x.outlet_id, omzet: n(x.omzet), trx: n(x.trx) })),
    kanal: kanal.map((x) => ({ kanal: x.kanal, omzet: n(x.omzet), trx: n(x.trx) })),
    jam: jam.map((x) => ({ dow: n(x.dow), jam: n(x.jam), trx: n(x.trx) })),
    menu: menu.map((x) => ({ nama: x.nama, qty: n(x.qty), omzet: n(x.omzet) })),
    kategori: kategori.map((x) => ({ nama: x.nama, qty: n(x.qty), omzet: n(x.omzet) })),
    outlet: outlet.map((x) => ({ outlet_id: x.outlet_id, nama: x.nama, omzet: n(x.omzet), trx: n(x.trx), hpp: n(x.hpp) })),
    shift_terbuka: n(shift?.n),
  };
}

/** profil_kurang(p_uid) — SECURITY DEFINER, tanpa cek pemanggil (sama seperti aslinya). */
export async function profilKurang(k: Konteks, a: { p_uid: string }): Promise<string[] | null> {
  const r = await satu(k, `SELECT EXISTS (SELECT 1 FROM penugasan WHERE pengguna_id = :uid AND peran IN ('kasir','barista','spv')) staf,
      p.foto_path, p.jenis_kelamin, p.tempat_lahir, p.tgl_lahir, p.alamat_ktp, p.maps_url, u.no_hp, p.darurat_nama, p.darurat_hp
    FROM pengguna u LEFT JOIN profil_karyawan p ON p.pengguna_id = u.id WHERE u.id = :uid`, { uid: a.p_uid });
  if (!r) return null; // SQL function tanpa baris → NULL
  if (!Number(r.staf)) return [];
  const kosong = (v: unknown) => v == null || String(v).trim() === "";
  return [
    r.foto_path == null && "Foto diri",
    r.jenis_kelamin == null && "Jenis kelamin",
    (kosong(r.tempat_lahir) || r.tgl_lahir == null) && "Tempat & tanggal lahir",
    kosong(r.alamat_ktp) && "Alamat sesuai KTP",
    r.maps_url == null && "Sharelok rumah (Google Maps)",
    kosong(r.no_hp) && "Nomor HP",
    (kosong(r.darurat_nama) || kosong(r.darurat_hp)) && "Kontak darurat",
  ].filter((x): x is string => Boolean(x));
}
