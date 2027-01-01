// Port RPC yang dipanggil dengan nama dinamis dan terlewat dari inventaris M1–M5 (ditemukan saat aplikasi disambungkan):
// pengeluaran laci POS, belanja bahan, setoran omzet, panel akses POS, kasbon, verifikasi setoran, koreksi rekonsiliasi.
import { randomUUID } from "node:crypto";
import { aturanTutupBuku, GalatRpc, hariIniWib, keUtcMikro, q, satu, tglOp, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, keJsonPg, kunci, peranDiOutlet, waktuPgJson } from "./umum";
import { kasRingkas } from "./kas";
import { cocokSesi } from "./rekonsiliasi";
import { operasionalBoleh, rekapSetoran } from "./pantau";
import { adminPosOutlet } from "./pos-akses";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : String(v));
const trim = (v: unknown) => (teks(v) ?? "").trim();
const uuidAtauNull = (v: unknown) => { const s = teks(v); if (s == null || s === "") return null; if (!/^[0-9a-f-]{36}$/i.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`); return s.toLowerCase(); };
const nullif = (s: string) => (s === "" ? null : s);

/** operasional_outlet_internal.catat_pengeluaran_pos(p) */
async function catatPengeluaranPosInternal(k: Konteks, p: Json): Promise<string> {
  const o = uuidAtauNull(p.outlet_id), req = uuidAtauNull(p.request_id);
  let sid = uuidAtauNull(p.sesi_id);
  const kat = uuidAtauNull(p.kategori_id), j = p.jumlah == null ? null : Number(p.jumlah), sumber = teks(p.sumber);
  const tb = await aturanTutupBuku(k);
  const d = p.tanggal != null ? String(p.tanggal).slice(0, 10) : tglOp(new Date(), tb);
  const als = teks(p.alasan)?.trim() ?? null;
  const acct = await punyaPeran(k, ["owner", "admin_pusat", "finance"]);
  if (!k.uid || !(await bolehOutlet(k, o)) || !(acct || (o != null && (await peranDiOutlet(k, o, ["kasir", "barista", "spv"]))))) throw new GalatRpc("Anda tidak berwenang mencatat pengeluaran outlet ini");
  if (Buffer.byteLength(JSON.stringify(p)) > 500000) throw new GalatRpc("Data terlalu besar");
  if (req == null) throw new GalatRpc("Identitas penyimpanan diperlukan");
  await kunci(k, `req:${req}`);
  const ket = nullif(trim(p.keterangan).slice(0, 200)) ?? "";
  const ada = await satu(k, "SELECT * FROM biaya_outlet WHERE request_id = ? AND outlet_id = ? AND dibuat_oleh = ?", [req, o, k.uid]);
  if (ada) {
    if (ada.kategori_id !== kat || Number(ada.jumlah) !== j || ada.sumber !== sumber || String(ada.tanggal) !== d || (sid != null && ada.sesi_kas_id !== sid) || (ada.keterangan ?? "") !== ket)
      throw new GalatRpc("Permintaan sudah tersimpan dengan isi berbeda. Muat ulang riwayat sebelum mencatat lagi.");
    return ada.id as string;
  }
  if (j == null || !Number.isFinite(j) || j <= 0 || j !== Math.round(j) || j > 1e12 || !["laci", "pusat"].includes(sumber ?? "")) throw new GalatRpc("Nominal atau sumber pembayaran tidak valid");
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND deleted_at IS NULL AND mode = 'asli'", [o]))) throw new GalatRpc("Outlet tidak tersedia");
  if (!(await satu(k, "SELECT 1 FROM kategori_biaya WHERE id = ?", [kat]))) throw new GalatRpc("Pilih kategori pengeluaran yang tersedia");
  await q(k, "SELECT id FROM outlet WHERE id = ? FOR UPDATE", [o]);
  let s: Json | undefined;
  if (sumber === "laci") {
    if (sid == null) {
      const calon = await q(k, `SELECT id FROM sesi_kas x WHERE x.outlet_id = ? AND x.mode = 'asli' AND x.pos_tim AND (x.ditutup_at IS NULL OR ?)`, [o, acct ? 1 : 0]);
      const pilihan: string[] = [];
      for (const c of calon) if (await cocokSesi(k, c.id as string, d)) pilihan.push(c.id as string);
      if (pilihan.length !== 1) throw new GalatRpc("Pilih shift yang benar untuk tanggal pengeluaran");
      sid = pilihan[0];
    }
    s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [sid]);
    if (!s || s.outlet_id !== o || s.mode !== "asli" || !Number(s.pos_tim) || !(await cocokSesi(k, s.id as string, d))) throw new GalatRpc("Kas atau tanggal tidak sesuai. Pilih shift yang benar");
    if (s.ditutup_at != null && (!acct || Number(s.pending_offline ?? 0) > 0)) throw new GalatRpc("Kas sudah ditutup atau masih ada antrean offline. Hubungi Akunting");
    if (d !== tglOp(new Date(), tb) && !acct) throw new GalatRpc("Pengeluaran laci POS harus dicatat untuk hari ini");
    if (s.ditutup_at != null && (als ?? "").length < 3) throw new GalatRpc("Isi alasan penambahan pengeluaran pada kas tertutup");
  } else sid = null;
  const final = s?.ditutup_at != null;
  const b = await sisip(final ? { ...k, biayaFinal: true } : k, "biaya_outlet", {
    outlet_id: o, tanggal: d, kategori_id: kat, jumlah: j, keterangan: nullif(trim(p.keterangan).slice(0, 200)), sumber, sesi_kas_id: sid, dibuat_oleh: k.uid, request_id: req,
  });
  if (final && s) {
    const h = await kasRingkas(k, s.id as string);
    const harus = Number(h?.seharusnya ?? 0);
    await ubah({ ...k, biayaFinal: true }, "sesi_kas", "id = ?", [s.id], (l) => ({ kas_seharusnya: harus, seharusnya: harus - Number(l.modal_laci ?? 0), selisih: Number(l.setoran ?? 0) - (harus - Number(l.modal_laci ?? 0)) }));
  }
  await catatLog(k, "tambah_pengeluaran_terhubung", "biaya_outlet", b.id as string, null,
    { outlet_id: o, tanggal: d, sesi_kas_id: sid, jumlah: j, alasan: als == null ? null : [...als].slice(0, 500).join(""), setoran_tetap: s?.setoran == null ? null : Number(s.setoran) });
  return b.id as string;
}

/** catat_pengeluaran_pos(p) */
export const catatPengeluaranPos = (k: Konteks, a: { p: Json }) => catatPengeluaranPosInternal(k, a.p ?? {});

/** catat_belanja_bahan(p) → operasional_outlet_internal.belanja_bahan */
export async function catatBelanjaBahan(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  let bid = await catatPengeluaranPosInternal(k, p);
  if (!(await satu(k, "SELECT 1 FROM biaya_outlet bo JOIN kategori_biaya kb ON kb.id = bo.kategori_id WHERE bo.id = ? AND kb.nama = 'Bahan Baku' AND bo.deleted_at IS NULL", [bid])))
    throw new GalatRpc("Rincian bahan hanya untuk pembelian Bahan Baku aktif");
  const items = p.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) throw new GalatRpc("Isi 1–100 bahan pembelian");
  if (new Set(items.map((z) => teks((z as Json)?.bahan_id))).size !== items.length) throw new GalatRpc("Bahan berulang");
  const isi: Json[] = [];
  for (const x of items as Json[]) {
    const b = await satu(k, "SELECT * FROM bahan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [uuidAtauNull(x.bahan_id)]);
    const qty = x.qty == null ? null : Number(x.qty);
    if (!b || qty == null || !Number.isFinite(qty) || qty <= 0 || qty > 999999999 || Math.round(qty * 1000) / 1000 !== qty) throw new GalatRpc("Bahan atau jumlah tidak valid");
    isi.push({ bahan_id: b.id, nama: b.nama, satuan: b.satuan_pakai, qty });
  }
  const r = await satu(k, "SELECT * FROM belanja_bahan_outlet WHERE biaya_id = ?", [bid]);
  if (r) {
    if (JSON.stringify(keJsonPg("belanja_bahan_outlet", r).items) !== JSON.stringify(isi)) throw new GalatRpc("Pembelian sudah tersimpan dengan rincian berbeda");
    return r.id as string;
  }
  bid = (await sisip(k, "belanja_bahan_outlet", { biaya_id: bid, outlet_id: uuidAtauNull(p.outlet_id), items: isi, dibuat_oleh: k.uid })).id as string;
  return bid;
}

/** matur_internal.buat_setoran(p) */
async function buatSetoranInternal(k: Konteks, p: Json): Promise<string> {
  const o = uuidAtauNull(p.outlet_id), cid = uuidAtauNull(p.client_id);
  if (!(await operasionalBoleh(k, o, "setoran"))) throw new GalatRpc("Tidak diizinkan");
  if (cid == null) throw new GalatRpc("ID pengajuan wajib");
  await kunci(k, `setoran:${o}`);
  const ada = await satu(k, "SELECT id FROM setoran_omzet WHERE client_id = ? AND outlet_id = ? AND penyetor_id = ?", [cid, o, k.uid]);
  if (ada) return ada.id as string;
  if (!["tunai", "transfer"].includes(teks(p.cara) ?? "") || trim(p.tujuan).length < 3 || trim(p.penanggung_jawab).length < 3) throw new GalatRpc("Isi cara, tujuan, dan penanggung jawab");
  if (p.cara === "tunai" && trim(p.pengambil).length < 3) throw new GalatRpc("Nama pengambil wajib");
  const waktu = p.waktu == null ? null : keUtcMikro(p.waktu);
  if (waktu == null || Date.parse(waktu.replace(" ", "T") + "Z") > Date.now() + 5 * 60000) throw new GalatRpc("Waktu penyerahan/transfer tidak valid");
  const bukti = teks(p.bukti_path);
  if (!bukti || !bukti.startsWith(`setoran/${o}/${k.uid}/`) || !(await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = 'operasional-bukti' AND BINARY name = ?", [bukti]))) throw new GalatRpc("Unggah foto pengambil atau bukti transfer");
  const rincian = p.rincian;
  if (!Array.isArray(rincian) || rincian.length < 1 || rincian.length > 93) throw new GalatRpc("Isi rincian tanggal omzet");
  if (new Set(rincian.map((z) => teks((z as Json)?.tanggal))).size !== rincian.length) throw new GalatRpc("Tanggal omzet berulang");
  const nm = (await satu(k, "SELECT nama FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid]))?.nama as string | undefined;
  if (nm == null) throw new GalatRpc("Akun tidak aktif");
  const sid = (await sisip(k, "setoran_omzet", {
    client_id: cid, outlet_id: o, cara: p.cara, waktu, penyetor_id: k.uid, penyetor_nama: nm, pengambil: nullif(trim(p.pengambil)), penanggung_jawab: trim(p.penanggung_jawab).slice(0, 150),
    tujuan: trim(p.tujuan).slice(0, 200), bukti_path: bukti, catatan: teks(p.catatan) == null ? null : [...String(p.catatan)].slice(0, 1000).join(""),
  })).id as string;
  const hariIni = hariIniWib();
  for (const x of rincian as Json[]) {
    const d = x.tanggal == null ? null : String(x.tanggal).slice(0, 10), nominal = x.jumlah == null ? null : Number(x.jumlah);
    if (d == null || d > hariIni || nominal == null || !Number.isFinite(nominal) || nominal <= 0) throw new GalatRpc("Tanggal/nominal rincian tidak valid");
    const rekap = ((await rekapSetoran(k, { p_outlet: o, p_dari: d, p_sampai: d })) as Json[])[0] ?? {};
    const sisa = Number(rekap.sisa ?? 0);
    if (nominal > Math.max(sisa, 0)) throw new GalatRpc(`Nominal tanggal ${d} melebihi sisa ${sisa}; minta Akunting memeriksa POS/catatan harian`);
    await sisip(k, "alokasi_setoran", { setoran_id: sid, tanggal: d, jumlah: nominal });
  }
  const { bukti_path: _b, ...tanpaBukti } = p;
  await catatLog(k, "buat", "setoran_omzet", sid, null, tanpaBukti);
  return sid;
}

/** buat_setoran(p) */
export async function buatSetoran(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  const sid = uuidAtauNull(p.sesi_kas_id), pengganti = uuidAtauNull(p.pengganti_id), o = uuidAtauNull(p.outlet_id);
  if (!k.uid || !(await operasionalBoleh(k, o, "setoran"))) throw new GalatRpc("Tidak diizinkan");
  const cid = uuidAtauNull(p.client_id);
  const lama = await satu(k, "SELECT id FROM setoran_omzet WHERE client_id = ? AND penyetor_id = ?", [cid, k.uid]);
  if (lama) return lama.id as string;
  const jml = Array.isArray(p.rincian) ? (p.rincian as Json[]).reduce((t, z) => t + Number(z.jumlah), 0) : null;
  let pid: string | null = null;
  if (sid != null) {
    await kunci(k, `pos-outlet:${o}`);
    const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? AND outlet_id = ? AND ditutup_at IS NULL AND pos_tim FOR UPDATE", [sid, o]);
    const w = p.waktu == null ? null : keUtcMikro(p.waktu);
    if (!s || (w != null && w < String(s.dibuka_at))) throw new GalatRpc("Sumber laci shift tidak valid");
    if (!(await satu(k, "SELECT 1 FROM pos_tim_anggota WHERE sesi_id = ? AND pengguna_id = ?", [sid, k.uid]))) throw new GalatRpc("Hanya anggota tim dapat menyerahkan dari laci shift ini");
    const kas = await kasRingkas(k, sid);
    if (jml != null && kas?.seharusnya != null && jml > Number(kas.seharusnya)) throw new GalatRpc("Penyerahan melebihi uang laci tercatat. Sinkronkan transaksi dan periksa pengeluaran dahulu");
  } else if (pengganti != null) {
    const old = await satu(k, "SELECT * FROM setoran_omzet WHERE id = ? AND outlet_id = ? AND status = 'ditolak' AND perpindahan_id IS NOT NULL FOR UPDATE", [pengganti, o]);
    if (!old) throw new GalatRpc("Setoran pengganti tidak valid");
    const kk = await satu(k, "SELECT jumlah FROM pos_kas_keluar WHERE id = ?", [old.perpindahan_id]);
    if (kk && Number(kk.jumlah) !== jml) throw new GalatRpc("Nominal pengganti harus sama dengan uang fisik yang sudah diserahkan");
    pid = old.perpindahan_id as string;
  }
  const rid = await buatSetoranInternal(k, p);
  if (sid != null) pid = (await sisip(k, "pos_kas_keluar", { sesi_id: sid, jumlah: jml, waktu: keUtcMikro(p.waktu), penyetor_id: k.uid, catatan: `Setoran ${rid}` })).id as string;
  if (pid != null) await ubah(k, "setoran_omzet", "id = ?", [rid], { perpindahan_id: pid });
  return rid;
}

/** panel_akses_pos_outlet() */
export async function panelAksesPosOutlet(k: Konteks) {
  const out: Json[] = [];
  const rows = await q(k, `SELECT o.id, o.nama, a.username, a.aktif, a.diubah_at, a.password_secret_id FROM outlet o
    LEFT JOIN matur_internal__pos_outlet_akses a ON a.outlet_id = o.id AND a.deleted_at IS NULL WHERE o.deleted_at IS NULL`);
  for (const r of rows) if (await adminPosOutlet(k, r.id as string))
    out.push({ id: r.id, nama: r.nama, username: r.username ?? null, aktif: r.aktif == null ? false : Boolean(Number(r.aktif)), diubah_at: r.diubah_at == null ? null : waktuPgJson(String(r.diubah_at)), sandi_tersimpan: r.password_secret_id != null });
  const kol = new Intl.Collator("en-US", { ignorePunctuation: true });
  return out.sort((a, b) => kol.compare(String(a.nama), String(b.nama)));
}

/** catat_kasbon(p_outlet, p_uid, p_tanggal, p_jumlah, p_cicilan, p_catatan, p_client) */
export async function catatKasbon(k: Konteks, a: { p_outlet: string; p_uid: string; p_tanggal: string | null; p_jumlah: number | null; p_cicilan: number | null; p_catatan: string | null; p_client?: string | null }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd"]))) throw new GalatRpc("Hanya HRD/Owner");
  const cl = a.p_client === undefined ? randomUUID() : a.p_client;
  if (cl == null) throw new GalatRpc("ID pencairan wajib");
  await kunci(k, `kasbon:${cl}`);
  const ada = await satu(k, "SELECT id FROM kasbon_staf WHERE client_id = ? AND dibuat_oleh = ?", [cl, k.uid]);
  if (ada) return ada.id;
  const j = a.p_jumlah == null ? null : Number(a.p_jumlah), c = a.p_cicilan == null ? null : Number(a.p_cicilan);
  if (j == null || j <= 0 || c == null || c <= 0 || c > j || a.p_tanggal == null || String(a.p_tanggal).slice(0, 10) > hariIniWib() || trim(a.p_catatan).length < 3) throw new GalatRpc("Data kasbon tidak valid");
  if (!(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND outlet_id = ?", [a.p_uid, a.p_outlet]))) throw new GalatRpc("Staf tidak terdaftar di outlet");
  const kid = (await sisip(k, "kasbon_staf", { outlet_id: a.p_outlet, pengguna_id: a.p_uid, tanggal: String(a.p_tanggal).slice(0, 10), jumlah: j, cicilan: c, catatan: [...String(a.p_catatan)].slice(0, 1000).join(""), dibuat_oleh: k.uid, client_id: cl })).id as string;
  await catatLog(k, "catat", "kasbon_staf", kid, null, { staf: a.p_uid, jumlah: j, cicilan: c });
  return kid;
}

/** verifikasi_setoran(p_id, p_setuju, p_alasan) */
export async function verifikasiSetoran(k: Konteks, a: { p_id: string; p_setuju: boolean; p_alasan: string | null }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Akunting/Pusat");
  const s = await satu(k, "SELECT * FROM setoran_omzet WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!s || s.status !== "menunggu") throw new GalatRpc("Setoran sudah diperiksa/tidak ditemukan");
  await kunci(k, `setoran:${s.outlet_id}`);
  if (trim(a.p_alasan).length < 3) throw new GalatRpc("Catatan verifikasi wajib");
  if (a.p_setuju) for (const x of await q(k, "SELECT * FROM alokasi_setoran WHERE setoran_id = ?", [a.p_id])) {
    const r = ((await rekapSetoran(k, { p_outlet: s.outlet_id as string, p_dari: String(x.tanggal), p_sampai: String(x.tanggal) })) as Json[])[0] ?? {};
    if (Number(r.sisa ?? 0) < 0) throw new GalatRpc(`Kas tanggal ${String(x.tanggal)} berubah/lebih setor; cocokkan ulang`);
  }
  await ubah(k, "setoran_omzet", "id = ?", [a.p_id], { status: a.p_setuju ? "disetujui" : "ditolak", alasan_verifikasi: [...String(a.p_alasan)].slice(0, 1000).join(""), diverifikasi_oleh: k.uid, diverifikasi_at: keUtcMikro(new Date().toISOString()) });
  await catatLog(k, "verifikasi", "setoran_omzet", a.p_id, keJsonPg("setoran_omzet", s), { setuju: a.p_setuju, alasan: a.p_alasan });
  return null;
}

/** koreksi_rekonsiliasi(p_outlet, p_tanggal, p_modal, p_koreksi, p_alasan) */
export async function koreksiRekonsiliasi(k: Konteks, a: { p_outlet: string; p_tanggal: string | null; p_modal: number | null; p_koreksi: number | null; p_alasan: string | null }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Akunting/Pusat");
  if (a.p_modal == null || a.p_modal < 0 || a.p_koreksi == null || a.p_tanggal == null || String(a.p_tanggal).slice(0, 10) > hariIniWib() || trim(a.p_alasan).length < 3) throw new GalatRpc("Tanggal, modal, koreksi, atau alasan tidak valid");
  await kunci(k, `setoran:${a.p_outlet}`);
  const tgl = String(a.p_tanggal).slice(0, 10);
  const lama = await satu(k, "SELECT * FROM rekonsiliasi_kas_harian WHERE outlet_id = ? AND tanggal = ? FOR UPDATE", [a.p_outlet, tgl]);
  const alasan = [...String(a.p_alasan)].slice(0, 1000).join("");
  if (lama) await ubah(k, "rekonsiliasi_kas_harian", "outlet_id = ? AND tanggal = ?", [a.p_outlet, tgl], { modal_ditahan: a.p_modal, koreksi: a.p_koreksi, alasan, diubah_oleh: k.uid, diubah_at: keUtcMikro(new Date().toISOString()) }, ["outlet_id", "tanggal"]);
  else await sisip(k, "rekonsiliasi_kas_harian", { outlet_id: a.p_outlet, tanggal: tgl, modal_ditahan: a.p_modal, koreksi: a.p_koreksi, alasan, diubah_oleh: k.uid }, { tanpaId: true });
  await catatLog(k, "koreksi", "rekonsiliasi_kas_harian", `${a.p_outlet}:${tgl}`, lama ? keJsonPg("rekonsiliasi_kas_harian", lama) : { alasan: null, diubah_at: null, diubah_oleh: null, koreksi: null, modal_ditahan: null, outlet_id: null, tanggal: null }, { modal: a.p_modal, koreksi: a.p_koreksi, alasan: a.p_alasan });
  return null;
}

/** setujui_jam_gaji(p_slip) */
export async function setujuiJamGaji(k: Konteks, a: { p_slip: string }) {
  if (!k.uid || !(await punyaPeran(k, ["owner", "hrd"]))) throw new GalatRpc("Hanya HRD/Owner");
  const g = await satu(k, "SELECT p.* FROM penggajian p JOIN slip_gaji x ON x.penggajian_id = p.id WHERE x.id = ? FOR UPDATE", [a.p_slip]);
  if (!g || g.status !== "draft") throw new GalatRpc("Slip bukan draft");
  const s = await satu(k, "SELECT hitungan_jam FROM slip_gaji WHERE id = ?", [a.p_slip]);
  const hj = s?.hitungan_jam == null ? null : (typeof s.hitungan_jam === "string" ? JSON.parse(s.hitungan_jam) : s.hitungan_jam) as Json | null;
  const bl = hj?.belum_lengkap;
  if (bl != null && Number.parseInt(String(bl), 10) > 0) throw new GalatRpc("Lengkapi absen pulang lalu hitung ulang");
  await ubah(k, "slip_gaji", "id = ?", [a.p_slip], { jam_disetujui: true, jam_disetujui_oleh: k.uid, jam_disetujui_at: keUtcMikro(new Date().toISOString()) });
  return null;
}

/** tolak_pengguna(p_uid) */
export async function tolakPengguna(k: Konteks, a: { p_uid: string }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  await ubah(k, "pengguna", "id = ? AND status = 'menunggu'", [a.p_uid], { status: "ditolak" });
  return null;
}

/** tolak_staf(p_uid) */
export async function tolakStaf(k: Konteks, a: { p_uid: string }) {
  if (!(await punyaPeran(k, ["hrd", "admin_gudang"]))) throw new GalatRpc("Tidak diizinkan");
  const hrd = await punyaPeran(k, ["hrd"]);
  const p = await satu(k, `SELECT id FROM pengguna WHERE id = ? AND status = 'menunggu' AND NOT akun_tablet
    AND (? OR JSON_UNQUOTE(JSON_EXTRACT(permintaan, '$.jenis')) = 'staf_outlet') FOR UPDATE`, [a.p_uid, hrd ? 1 : 0]);
  if (!p || (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? LIMIT 1", [a.p_uid]))) throw new GalatRpc("Pendaftar sudah diproses atau tidak diizinkan");
  await ubah(k, "pengguna", "id = ?", [a.p_uid], { status: "ditolak" });
  return null;
}
