// M2 batch B: port RPC ringkasan kas & rekap (kas tim, kas tertinggal, riwayat tutup otomatis, rekap produk,
// hak pembayaran laporan, cadangan draft SO, jalur buka/tutup sesi lama).
import { aman, GalatRpc, keUtcMikro, q, satu, waktuPg, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { peranDiOutlet, urutNama } from "./umum";
import { adminPosOutlet } from "./pos-akses";

type Json = Record<string, unknown>;
const nn = (v: unknown) => (v == null ? null : Number(v));
const tsJson = (v: unknown) => (v == null ? null : waktuPg(String(v)));

/** matur_internal.kas_ringkas(p_sesi) */
export async function kasRingkas(k: Konteks, sesi: string): Promise<Json | null> {
  if (!k.uid) return null;
  const r = await satu(k, `SELECT s.modal_laci,
      (SELECT SUM(IF(p.metode = 'tunai', p.nominal, NULL)) FROM transaksi t JOIN pembayaran p ON p.transaksi_id = t.id WHERE t.sesi_kas_id = s.id AND t.status = 'lunas') tunai,
      (SELECT SUM(IF(p.metode <> 'tunai', p.nominal, NULL)) FROM transaksi t JOIN pembayaran p ON p.transaksi_id = t.id WHERE t.sesi_kas_id = s.id AND t.status = 'lunas') non_tunai,
      (SELECT COUNT(DISTINCT t.id) FROM transaksi t JOIN pembayaran p ON p.transaksi_id = t.id WHERE t.sesi_kas_id = s.id AND t.status = 'lunas') jumlah,
      (SELECT SUM(jumlah) FROM biaya_outlet WHERE sesi_kas_id = s.id AND sumber = 'laci' AND deleted_at IS NULL) laci,
      (SELECT SUM(jumlah) FROM pos_kas_keluar WHERE sesi_id = s.id) keluar
    FROM sesi_kas s WHERE s.id = ?`, [sesi]);
  if (!r) return null;
  const tunai = Number(r.tunai ?? 0), laci = Number(r.laci ?? 0), keluar = Number(r.keluar ?? 0);
  return {
    modal: nn(r.modal_laci), tunai, non_tunai: Number(r.non_tunai ?? 0), transaksi: Number(r.jumlah ?? 0), laci, keluar,
    seharusnya: r.modal_laci == null ? null : Number(r.modal_laci) + tunai - laci - keluar,
  };
}

/** ringkasan_kas_tim(p_sesi) */
export async function ringkasanKasTim(k: Konteks, a: { p_sesi: string }) {
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ?", [a.p_sesi]);
  if (!k.uid || !(await bolehOutlet(k, (s?.outlet_id as string) ?? null))) throw new GalatRpc("Tidak diizinkan");
  const kas = await kasRingkas(k, a.p_sesi);
  if (!kas || !s) return null;
  const pindah = await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pindah WHERE sesi_id = ? AND selesai_at IS NOT NULL AND bersih_at IS NULL", [a.p_sesi]);
  const aktual = s.fisik_akhir != null ? Number(s.fisik_akhir) : s.setoran == null || s.modal_laci == null ? null : Number(s.setoran) + Number(s.modal_laci);
  return {
    ...kas, pindah_menunggu: Number(pindah?.n ?? 0), id: s.id, nama: s.nama_kasir ?? null, batas_at: tsJson(s.batas_at), dibuka_at: tsJson(s.dibuka_at), ditutup_at: tsJson(s.ditutup_at),
    rekap_status: s.rekap_status ?? null, pending: nn(s.pending_offline), aktual, selisih: nn(s.selisih), catatan: s.catatan_tutup ?? null,
  };
}

/** matur_internal.boleh_tutup_tertinggal(o) */
async function bolehTutupTertinggal(k: Konteks, o: string) {
  if (!k.uid) return false;
  if (await punyaPeran(k, ["owner"])) return true;
  if (await satu(k, "SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif' WHERE t.pengguna_id = ? AND t.outlet_id = ? AND t.peran = 'spv'", [k.uid, o])) return true;
  return (await punyaPeran(k, ["admin_gudang"])) && (await adminPosOutlet(k, o));
}

const PIC = "(SELECT u.nama FROM pos_serah_terima st JOIN pengguna u ON u.id = st.pic_id WHERE st.sesi_id = s.id ORDER BY st.mulai_at DESC LIMIT 1)";

/** kas_tertinggal() — kas tim yang lewat batas / izinnya habis dan belum ditutup. */
export async function kasTertinggal(k: Konteks) {
  const rows = await q(k, `SELECT s.*, o.nama outlet, ${PIC} pic, UTC_TIMESTAMP(6) > s.batas_at lewat,
      (SELECT COUNT(*) FROM transaksi t WHERE t.sesi_kas_id = s.id AND t.status = 'lunas' AND t.status_pesanan <> 'diambil') aktif
    FROM sesi_kas s JOIN outlet o ON o.id = s.outlet_id
    WHERE s.mode = 'asli' AND s.ditutup_at IS NULL AND s.pos_tim AND (UTC_TIMESTAMP(6) > s.batas_at
      OR NOT EXISTS (SELECT 1 FROM matur_internal__pos_izin i WHERE i.sesi_id = s.id AND i.ditarik_at IS NULL AND i.sampai_at > UTC_TIMESTAMP(6)))
    ORDER BY s.dibuka_at`);
  const out: Json[] = [];
  for (const s of rows) {
    if (!(await bolehTutupTertinggal(k, s.outlet_id as string))) continue;
    out.push({ id: s.id, outlet_id: s.outlet_id, outlet: s.outlet, nama: s.nama_kasir ?? null, tanggal: s.tanggal_shift ?? null, dibuka_at: tsJson(s.dibuka_at), batas_at: tsJson(s.batas_at),
      lewat_batas: s.lewat == null ? null : Number(s.lewat) === 1, pic: s.pic ?? null, kas: await kasRingkas(k, s.id as string), pesanan_aktif: Number(s.aktif) });
  }
  return out;
}

/** riwayat_kas_otomatis() — kas yang ditutup otomatis 60 hari terakhir. */
export async function riwayatKasOtomatis(k: Konteks) {
  const rows = await q(k, `SELECT s.*, o.nama outlet, ${PIC} pic,
      (SELECT COUNT(*) FROM transaksi t WHERE t.sesi_kas_id = s.id AND t.status = 'lunas') trx, (SELECT nama FROM pengguna WHERE id = s.dihitung_oleh) oleh
    FROM sesi_kas s JOIN outlet o ON o.id = s.outlet_id
    WHERE s.tutup_otomatis AND s.ditutup_at > UTC_TIMESTAMP(6) - INTERVAL 60 DAY ORDER BY s.ditutup_at DESC`);
  const out: Json[] = [];
  for (const s of rows) {
    if (!(await bolehTutupTertinggal(k, s.outlet_id as string))) continue;
    out.push({ id: s.id, outlet: s.outlet, tanggal: s.tanggal_shift ?? null, dibuka_at: tsJson(s.dibuka_at), ditutup_at: tsJson(s.ditutup_at), pic: s.pic ?? null,
      modal: nn(s.modal_laci), seharusnya: nn(s.kas_seharusnya), fisik: nn(s.fisik_akhir), selisih: nn(s.selisih), transaksi: Number(s.trx),
      dihitung_at: tsJson(s.dihitung_at), dihitung_oleh: s.oleh ?? null, catatan: s.catatan_tutup ?? null });
  }
  return out;
}

/** rekap_produk_pos(p_outlet, p_dari, p_sampai) — SECURITY INVOKER: tunduk RLS pemanggil. */
export async function rekapProdukPos(k: Konteks, a: { p_outlet: string | null; p_dari: string | null; p_sampai: string | null }) {
  const dari = keUtcMikro(a.p_dari), sampai = keUtcMikro(a.p_sampai);
  const selang = dari && sampai ? Date.parse(sampai.replace(" ", "T") + "Z") - Date.parse(dari.replace(" ", "T") + "Z") : null;
  if (!k.uid || a.p_outlet == null || (selang != null && (selang <= 0 || selang > 94 * 864e5))) throw new GalatRpc("Periode rekap tidak valid");
  if (selang == null) return [];
  const rows = await q(k, `SELECT COALESCE(kt.nama, 'Tanpa kategori') kategori, COALESCE(kt.urutan, 999) urutan, i.menu_id, i.nama, SUM(i.qty) qty, SUM(i.qty * i.harga) nilai
    FROM ${aman("transaksi")} t JOIN ${aman("item_transaksi")} i ON i.transaksi_id = t.id LEFT JOIN ${aman("menu")} m ON m.id = i.menu_id LEFT JOIN ${aman("kategori_menu")} kt ON kt.id = m.kategori_id
    WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ?
    GROUP BY kt.nama, kt.urutan, i.menu_id, i.nama`, [a.p_outlet, dari, sampai]);
  return rows.map((r) => ({ kategori: r.kategori, urutan: Number(r.urutan), menu_id: r.menu_id ?? null, nama: r.nama, qty: Number(r.qty), nilai: Number(r.nilai) }));
}

// ---------------- hak pembayaran laporan ----------------
/** laporan_lanjut_internal.boleh(l) */
async function bolehLaporan(k: Konteks, l: string) {
  if (!k.uid) return false;
  const x = await satu(k, "SELECT outlet_id, mitra_disetujui, mitra_buka_at <= UTC_TIMESTAMP(6) buka FROM laporan_bulanan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [l]);
  if (!x) return false;
  if (await punyaPeran(k, ["owner", "admin_pusat", "finance"])) return true;
  if ((await peranDiOutlet(k, x.outlet_id as string, ["mitra"])) && Number(x.mitra_disetujui) === 1 && Number(x.buka) === 1) return true;
  return (await punyaPeran(k, ["manajer_area"])) && (await bolehOutlet(k, x.outlet_id as string));
}

/** hak_pembayaran_laporan(l) — daftar penerima transfer / bagi hasil dari laporan resmi. */
export async function hakPembayaranLaporan(k: Konteks, a: { l: string }) {
  if (!(await bolehLaporan(k, a.l))) throw new GalatRpc("Laporan tidak dapat diakses");
  const b = await satu(k, "SELECT transfer, bagi_hasil FROM laporan_bulanan WHERE id = ?", [a.l]);
  const arr = (v: unknown) => { const x = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(x) ? (x as Json[]) : []; };
  const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
  const transfer = arr(b?.transfer), bagi = arr(b?.bagi_hasil);
  const out: Json[] = [];
  transfer.forEach((t, i) => {
    const atas = teks(t?.atas_nama);
    out.push({ key: `transfer:${i + 1}`, nama: atas ? atas : teks(t?.keterangan), jenis: teks(t?.keterangan), jumlah: t?.jumlah == null ? null : Number(teks(t.jumlah)), bank: teks(t?.bank), rekening: teks(t?.no_rekening) });
  });
  const RE = /(pengelola|pusat)/i;
  const trPusat = transfer.some((tr) => RE.test(`${teks(tr?.atas_nama) ?? ""} ${teks(tr?.keterangan) ?? ""}`));
  bagi.forEach((t, i) => {
    if (transfer.length === 0 || (RE.test(teks(t?.nama) ?? "") && !trPusat))
      out.push({ key: `bagi:${i + 1}`, nama: teks(t?.nama), jenis: teks(t?.persen) == null ? null : `Bagi hasil ${teks(t?.persen)}%`, jumlah: t?.jumlah == null ? null : Number(teks(t.jumlah)), bank: null, rekening: null });
  });
  return out.filter((x) => x.jumlah != null && (x.jumlah as number) > 0).sort((p, r) => urutNama(p.key, r.key));
}

// ---------------- draft SO ----------------
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
/** cadangkan_draft_so(p) — SECURITY INVOKER: RLS draft_opname_outlet (hanya milik sendiri, peran outlet/pusat). */
export async function cadangkanDraftSo(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const t = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
  const uuid = (v: unknown) => { const s = t(v); if (s != null && !UUID.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`); return s?.toLowerCase() ?? null; };
  const id = uuid(p.id), o = uuid(p.outletId), tanggal = t(p.tanggal), scope = t(p.scope), vs = t(p.updatedAt);
  if (vs != null && !/^\s*[+-]?\d+\s*$/.test(vs)) throw new GalatRpc(`invalid input syntax for type bigint: "${vs}"`);
  const versi = vs == null ? null : Number(vs);
  const boleh = !!k.uid && ((await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "hrd", "finance"])) || (o != null && (await peranDiOutlet(k, o, ["kasir", "barista", "spv"]))));
  if (!boleh) throw new GalatRpc('new row violates row-level security policy for table "draft_opname_outlet"');
  const ada = id == null ? undefined : await satu(k, "SELECT * FROM draft_opname_outlet WHERE id = ? FOR UPDATE", [id]);
  if (!ada) {
    await k.c.query("INSERT INTO draft_opname_outlet (id, pengguna_id, outlet_id, tanggal, scope, versi, data, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))",
      [id, k.uid, o, tanggal, scope, versi, JSON.stringify(p)]);
    return null;
  }
  // ON CONFLICT DO UPDATE: baris lama diperiksa kebijakan UPDATE (USING) lebih dulu, sebelum klausa WHERE
  const bolehLama = ada.pengguna_id === k.uid && ((await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "hrd", "finance"])) || (await peranDiOutlet(k, ada.outlet_id as string, ["kasir", "barista", "spv"])));
  if (!bolehLama) throw new GalatRpc('new row violates row-level security policy (USING expression) for table "draft_opname_outlet"');
  if (versi != null && Number(ada.versi) < versi && ada.pengguna_id === k.uid && ada.outlet_id === o && String(ada.tanggal) === tanggal && ada.scope === scope)
    await k.c.query("UPDATE draft_opname_outlet SET data = ?, versi = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [JSON.stringify(p), versi, id]);
  return null;
}

/** buka_sesi_kas / tutup_sesi_kas: jalur lama yang sudah dimatikan di produksi. */
export async function bukaSesiKas() { throw new GalatRpc("Buka sesi tim dengan kode staf/PIN pada tablet yang disetujui"); }
export async function tutupSesiKas() { throw new GalatRpc("Gunakan penutupan kas tim"); }
