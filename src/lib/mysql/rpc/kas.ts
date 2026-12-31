// M2 batch B: port RPC ringkasan kas & rekap (kas tim, kas tertinggal, riwayat tutup otomatis, rekap produk,
// hak pembayaran laporan, cadangan draft SO, jalur buka/tutup sesi lama).
import { aman, GalatRpc, keUtcMikro, q, satu, waktuPg, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, peranDiOutlet, urutNama } from "./umum";
import { panjang, trimPg } from "./pengguna";
import { ubah } from "./tulis";
import { adminPosOutlet } from "./pos-akses";

type Json = Record<string, unknown>;
const nn = (v: unknown) => (v == null ? null : Number(v));
/** time → teks PG (pecahan detik nol dibuang). */
const jamPg = (v: unknown) => (v == null ? null : String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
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
export async function bolehLaporan(k: Konteks, l: string) {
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

// ---------------- batch D: tutup/hitung kas tertinggal, kasbon, tim karyawan ----------------
/** tutup_kas_tertinggal(p_sesi, p_aktual, p_alasan) — admin menutup kas tim yang tersangkut. */
export async function tutupKasTertinggal(k: Konteks, a: { p_sesi: string; p_aktual: number | null; p_alasan: string | null }) {
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [a.p_sesi]);
  if (!s || s.ditutup_at != null || !Number(s.pos_tim)) throw new GalatRpc("Kas tidak ditemukan atau sudah ditutup");
  if (!(await bolehTutupTertinggal(k, s.outlet_id as string))) throw new GalatRpc("Hanya Owner, SPV outlet ini, atau Admin Gudang");
  const aktifIzin = await satu(k, "SELECT UTC_TIMESTAMP(6) > ? lewat, EXISTS (SELECT 1 FROM matur_internal__pos_izin i WHERE i.sesi_id = ? AND i.ditarik_at IS NULL AND i.sampai_at > UTC_TIMESTAMP(6)) izin", [s.batas_at, s.id]);
  const tersangkut = Number(aktifIzin!.lewat) === 1 || Number(aktifIzin!.izin) === 0;
  if (!tersangkut) throw new GalatRpc("Kas masih aktif di tablet. Tutup lewat tablet (Tutup Shift) atau kunci tablet dahulu");
  if (a.p_aktual == null || a.p_aktual < 0) throw new GalatRpc("Isi uang fisik di laci (termasuk modal)");
  if (panjang(trimPg(a.p_alasan)) < 5) throw new GalatRpc("Alasan minimal 5 karakter");
  const h = (await kasRingkas(k, s.id as string))!;
  const harus = Number(h.seharusnya), modal = Number(s.modal_laci), aktual = Number(a.p_aktual);
  const kini = new Date();
  await ubah(k, "sesi_kas", "id = ?", [s.id], { ditutup_at: kini, ditutup_oleh: k.uid, fisik_akhir: aktual, kas_seharusnya: harus, setoran: aktual - modal,
    seharusnya: harus - modal, selisih: aktual - harus, rekap_status: "final", catatan_tutup: [...`Ditutup admin (kas tertinggal): ${trimPg(a.p_alasan)}`].slice(0, 1000).join("") });
  await ubah(k, "matur_internal__pos_izin", "sesi_id = ?", [s.id], (l) => ({ ditarik_at: l.ditarik_at ?? kini }));
  await ubah(k, "pos_serah_terima", "sesi_id = ? AND selesai_at IS NULL", [s.id], { selesai_at: kini });
  await catatLog(k, "tutup_kas_tertinggal", "sesi_kas", String(s.id), null, { ...h, aktual, alasan: a.p_alasan });
  return { ...h, aktual, selisih: aktual - harus };
}

/** hitung_kas_otomatis(p_sesi, p_aktual, p_catatan) — hitung fisik kas yang ditutup otomatis. */
export async function hitungKasOtomatis(k: Konteks, a: { p_sesi: string; p_aktual: number | null; p_catatan: string | null }) {
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [a.p_sesi]);
  if (!s || !Number(s.tutup_otomatis)) throw new GalatRpc("Kas tidak ditemukan");
  if (s.dihitung_at != null) throw new GalatRpc("Kas ini sudah dihitung");
  if (!(await bolehTutupTertinggal(k, s.outlet_id as string))) throw new GalatRpc("Hanya Owner, SPV outlet ini, atau Admin Gudang");
  if (a.p_aktual == null || a.p_aktual < 0) throw new GalatRpc("Isi uang fisik di laci (termasuk modal)");
  const harus = s.kas_seharusnya == null ? null : Number(s.kas_seharusnya), aktual = Number(a.p_aktual);
  if (harus != null && aktual !== harus && panjang(trimPg(a.p_catatan)) < 3) throw new GalatRpc("Catatan wajib bila ada selisih");
  const cat = s.catatan_tutup == null ? null : [...`${s.catatan_tutup} Dihitung: ${trimPg(a.p_catatan) || "sesuai"}`].slice(0, 1000).join("");
  await ubah(k, "sesi_kas", "id = ?", [s.id], { fisik_akhir: aktual, setoran: s.modal_laci == null ? null : aktual - Number(s.modal_laci), selisih: harus == null ? null : aktual - harus,
    dihitung_at: new Date(), dihitung_oleh: k.uid, catatan_tutup: cat });
  await catatLog(k, "hitung_kas_otomatis", "sesi_kas", String(s.id), null, { aktual, seharusnya: harus, catatan: a.p_catatan });
  return { selisih: harus == null ? null : aktual - harus };
}

/** ringkasan_kasbon(p_outlet) — HRD/Owner/Finance. */
export async function ringkasanKasbon(k: Konteks, a: { p_outlet: string }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd", "finance"]))) throw new GalatRpc("Hanya HRD/Owner/Akunting");
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [a.p_outlet]))) throw new GalatRpc("Outlet tidak ditemukan");
  const staf = (await q(k, `SELECT u.id, u.nama FROM pengguna u WHERE u.status = 'aktif' AND EXISTS (SELECT 1 FROM penugasan p WHERE p.pengguna_id = u.id AND p.outlet_id = ? AND p.peran IN ('kasir', 'barista', 'spv'))`, [a.p_outlet]))
    .sort((x, y) => urutNama(x.nama, y.nama)).map((r) => ({ id: r.id, nama: r.nama }));
  const rows = await q(k, `SELECT k.id, u.nama, k.tanggal, k.jumlah, k.cicilan, k.catatan, k.created_at,
      (SELECT SUM(IF(g.status = 'final', x.jumlah, NULL)) FROM kasbon_potongan x JOIN slip_gaji s ON s.id = x.slip_id JOIN penggajian g ON g.id = s.penggajian_id WHERE x.kasbon_id = k.id) terbayar,
      (SELECT SUM(IF(g.status = 'draft', x.jumlah, NULL)) FROM kasbon_potongan x JOIN slip_gaji s ON s.id = x.slip_id JOIN penggajian g ON g.id = s.penggajian_id WHERE x.kasbon_id = k.id) draft
    FROM kasbon_staf k JOIN pengguna u ON u.id = k.pengguna_id WHERE k.outlet_id = ? ORDER BY k.tanggal DESC, k.created_at DESC`, [a.p_outlet]);
  return { staf, rows: rows.map((r) => ({ id: r.id, nama: r.nama, tanggal: r.tanggal, jumlah: nn(r.jumlah), cicilan: nn(r.cicilan), catatan: r.catatan ?? null, terbayar: Number(r.terbayar ?? 0), draft: Number(r.draft ?? 0) })) };
}

/** ringkasan_tim_karyawan(p_outlet) — jadwal hari ini + sesi tim terbuka, untuk staf outlet. */
export async function ringkasanTimKaryawan(k: Konteks, a: { p_outlet: string }) {
  if (!k.uid || !(await peranDiOutlet(k, a.p_outlet, ["kasir", "barista", "spv"]))) throw new GalatRpc("Tidak diizinkan");
  const jadwal = (await q(k, `SELECT u.id, u.nama, sh.nama shift, CAST(sh.jam_mulai AS CHAR) mulai, CAST(sh.jam_selesai AS CHAR) selesai, a.id IS NOT NULL hadir, a.pulang_at IS NOT NULL pulang
    FROM jadwal_shift j JOIN shift_outlet sh ON sh.id = j.shift_id JOIN pengguna u ON u.id = j.pengguna_id LEFT JOIN absensi a ON a.jadwal_id = j.id
    WHERE j.outlet_id = ? AND j.status = 'terbit' AND (j.tanggal = DATE(UTC_TIMESTAMP(6) + INTERVAL 7 HOUR) OR (a.pulang_at IS NULL AND a.masuk_at > UTC_TIMESTAMP(6) - INTERVAL 20 HOUR))`, [a.p_outlet]))
    .sort((x, y) => (String(x.mulai) < String(y.mulai) ? -1 : String(x.mulai) > String(y.mulai) ? 1 : urutNama(x.nama, y.nama)))
    .map((r) => ({ id: r.id, nama: r.nama, shift: r.shift, mulai: jamPg(r.mulai), selesai: jamPg(r.selesai), hadir: Number(r.hadir) === 1, pulang: Number(r.pulang) === 1 }));
  const s = await satu(k, `SELECT s.id, s.nama_kasir, u.nama FROM sesi_kas s JOIN pengguna u ON u.id = s.kasir_id WHERE s.outlet_id = ? AND s.mode = 'asli' AND s.ditutup_at IS NULL ORDER BY s.dibuka_at DESC LIMIT 1`, [a.p_outlet]);
  const sesi = s ? { id: s.id, nama: s.nama_kasir ?? null, pembuka: s.nama, anggota: (await q(k, "SELECT pengguna_id FROM pos_tim_anggota WHERE sesi_id = ?", [s.id])).map((m) => m.pengguna_id) } : null;
  return { jadwal, sesi };
}
