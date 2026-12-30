// M2 batch G: alur shift opsional POS (pos_kas_internal) — panel, status POS tim, riwayat, tutup kas outlet.
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { bolehOutlet } from "./izin";
import { catatLog, peranDiOutlet, sha256, urutNama, waktuPgJson } from "./umum";
import { adminPosOutlet } from "./pos-akses";
import { perangkatLangsung, siapkanLangsung } from "./pos-checkout";
import { kasRingkas } from "./kas";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
const JAUH_JSON = "2099-12-31T23:59:59+00:00";
const ts = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const js = (v: unknown) => (v == null ? null : typeof v === "string" ? JSON.parse(v) : v);
const nn = (v: unknown) => (v == null ? null : Number(v));

/** panel_alur_shift_pos() — daftar outlet yang dikelola + status switch alur shift. */
export async function panelAlurShiftPos(k: Konteks) {
  const rows = await q(k, "SELECT o.id, o.nama, a.aktif, a.pin_hash IS NOT NULL ada_pin, a.versi FROM outlet o LEFT JOIN pos_kas_internal__aturan_shift a ON a.outlet_id = o.id WHERE o.deleted_at IS NULL");
  const out: Json[] = [];
  for (const r of rows.sort((x, y) => urutNama(x.nama, y.nama)))
    if (await adminPosOutlet(k, r.id as string)) out.push({ id: r.id, nama: r.nama, aktif: Number(r.aktif ?? 0) === 1, ada_pin: Number(r.ada_pin) === 1, versi: Number(r.versi ?? 0) });
  return out;
}

/** pos_kas_internal.ringkas_shift(sid) */
export async function ringkasShift(k: Konteks, sid: string | null): Promise<Json | null> {
  if (!sid) return null;
  const s = await satu(k, "SELECT * FROM pos_kas_internal__shift_baru WHERE id = ?", [sid]);
  if (!s) return null;
  const rentang = "AND created_at >= ? AND (? IS NULL OR created_at < ?)";
  const w = [s.mulai_at, s.selesai_at, s.selesai_at];
  const t = (await satu(k, `SELECT SUM(IF(p.metode = 'tunai', p.nominal, NULL)) tunai, SUM(IF(p.metode <> 'tunai', p.nominal, NULL)) non_tunai, COUNT(DISTINCT t.id) jumlah
    FROM transaksi t JOIN pembayaran p ON p.transaksi_id = t.id WHERE t.sesi_kas_id = ? AND t.status = 'lunas' AND t.created_at >= ? AND (? IS NULL OR t.created_at < ?)`, [s.sesi_id, ...w]))!;
  const v = (await satu(k, `SELECT COUNT(*) n FROM transaksi WHERE sesi_kas_id = ? AND status = 'void' ${rentang}`, [s.sesi_id, ...w]))!;
  const b = (await satu(k, `SELECT SUM(jumlah) n FROM biaya_outlet WHERE sesi_kas_id = ? AND sumber = 'laci' AND deleted_at IS NULL ${rentang}`, [s.sesi_id, ...w]))!;
  const kk = (await satu(k, `SELECT SUM(jumlah) n FROM pos_kas_keluar WHERE sesi_id = ? ${rentang}`, [s.sesi_id, ...w]))!;
  const tunai = Number(t.tunai ?? 0), bj = Number(b.n ?? 0), kj = Number(kk.n ?? 0);
  const harus = s.awal == null ? null : Number(s.awal) + tunai - bj - kj;
  return { id: s.id, sesi_id: s.sesi_id, nama: s.nama, pic_id: s.pic_id, label: s.label, mulai_at: ts(s.mulai_at), selesai_at: ts(s.selesai_at), awal: nn(s.awal), aktual: nn(s.aktual),
    catatan: s.catatan ?? null, laporan: js(s.laporan), tim: js(s.tim), tunai, non_tunai: Number(t.non_tunai ?? 0), jumlah: Number(t.jumlah ?? 0), void: Number(v.n),
    pengeluaran: bj, keluar: kj, seharusnya: harus, selisih: s.aktual == null || harus == null ? null : Number(s.aktual) - harus };
}

/** pos_kas_internal.roster_shift(o) — staf outlet aktif, yang terjadwal hari ini lebih dulu. */
export async function rosterShift(k: Konteks, o: string) {
  const tgl = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const staf = await q(k, `SELECT u.id, u.nama, p.foto_path FROM pengguna u LEFT JOIN profil_karyawan p ON p.pengguna_id = u.id
    WHERE u.status = 'aktif' AND NOT u.akun_tablet AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.outlet_id = ? AND t.peran IN ('kasir', 'barista', 'spv'))`, [o]);
  const out: (Json & { _j: boolean })[] = [];
  for (const u of staf) {
    const j = await q(k, `SELECT DISTINCT CONCAT(sh.nama, ' ', DATE_FORMAT(sh.jam_mulai, '%H:%i'), '–', DATE_FORMAT(sh.jam_selesai, '%H:%i')) l FROM jadwal_shift j JOIN shift_outlet sh ON sh.id = j.shift_id
      WHERE j.pengguna_id = ? AND j.outlet_id = ? AND j.status = 'terbit' AND j.tanggal = ?`, [u.id, o, tgl]);
    const label = j.length ? j.map((x) => String(x.l)).sort(urutNama).join(", ") : null;
    out.push({ id: u.id, nama: u.nama, foto_path: u.foto_path ?? null, terjadwal: label != null, label: label ?? "Pengganti", _j: label != null });
  }
  out.sort((x, y) => Number(y._j) - Number(x._j) || urutNama(x.nama, y.nama));
  return out.map(({ _j, ...r }) => r);
}

/** status_pos_tim(p_outlet, p_device, p_token, p_perbarui) → pos_kas_internal.status_shift. */
export async function statusPosTim(k: Konteks, a: { p_outlet: string; p_device: string | null; p_token: string | null; p_perbarui?: boolean | null }) {
  const o = a.p_outlet, d = a.p_device ?? "";
  const kp = { ...k, sekarang: new Date() };
  if (!a.p_device) throw new GalatRpc("Masuk kembali dengan username/password outlet yang aktif");
  const r = await siapkanLangsung(kp, o, d, a.p_token ?? undefined);
  const s = r.sesi;
  const nama = (await satu(k, "SELECT nama FROM outlet WHERE id = ?", [o]))?.nama as string;
  const omzet = (await satu(k, "SELECT COALESCE(SUM(total), 0) total, COUNT(*) jumlah FROM transaksi WHERE sesi_kas_id = ? AND status = 'lunas'", [s.id]))!;
  const hasil: Json = {
    langsung: true, server_at: new Date().toISOString(), device: { id: r.dev, nama, status: "aktif" }, mode: "kasir", boleh: true,
    sesi: { id: s.id, nama: s.nama_kasir ?? null, pembuka_id: s.kasir_id, modal: nn(s.modal_laci), buka_at: ts(s.dibuka_at), batas_at: JAUH_JSON, shift_id: s.shift_id ?? null, tanggal: s.tanggal_shift ?? null,
      kas_harian: true, legacy: false, perangkat_sama: true, anggota: [], aktif_tim: true },
    izin: { id: r.izin.id, mulai_at: ts(r.izin.mulai_at), sampai_at: JAUH_JSON }, katalog: r.katalog, roster: [], pic: null,
    operator: { id: k.uid, nama: `POS ${nama}`, kasir: true }, omzet: { total: Number(omzet.total), jumlah: Number(omzet.jumlah) },
  };
  const aturan = await satu(k, "SELECT aktif, diubah_at FROM pos_kas_internal__aturan_shift WHERE outlet_id = ?", [o]);
  const sh = await satu(k, "SELECT * FROM pos_kas_internal__shift_baru WHERE sesi_id = ? AND selesai_at IS NULL LIMIT 1", [s.id]);
  const aktif = Number(aturan?.aktif ?? 0) === 1 && aturan?.diubah_at != null && String(s.dibuka_at) >= String(aturan.diubah_at);
  if (sh || aktif) {
    const dev = await perangkatLangsung(k, o, d);
    const boleh = !!sh && !!(await satu(k, "SELECT 1 FROM pos_kas_internal__shift_unlock z WHERE z.sesi_id = ? AND z.perangkat_id <=> ? AND z.token_hash = ?", [s.id, dev, sha256(a.p_token || d)]));
    Object.assign(hasil, { alur_shift: true, shift_aktif: await ringkasShift(k, (sh?.id as string) ?? null), pilihan: await rosterShift(k, o), boleh });
    if (sh) hasil.operator = { id: sh.pic_id, nama: sh.nama, kasir: true };
  }
  return hasil;
}

/** riwayat_alur_shift_pos(p_outlet, p_device) — 60 kas tim/tertutup terakhir. */
export async function riwayatAlurShiftPos(k: Konteks, a: { p_outlet: string; p_device: string | null }) {
  const o = a.p_outlet;
  const dev = await perangkatLangsung(k, o, a.p_device ?? undefined);
  if (!dev && !(await adminPosOutlet(k, o)) && !((await peranDiOutlet(k, o, ["kasir", "barista", "spv"])) && (await bolehOutlet(k, o)))) throw new GalatRpc("Tidak berwenang");
  const rows = await q(k, "SELECT id, CAST(tanggal_shift AS CHAR) tanggal_shift, dibuka_at, ditutup_at, fisik_akhir, selisih FROM sesi_kas WHERE outlet_id = ? AND (pos_tim OR ditutup_at IS NOT NULL) ORDER BY dibuka_at DESC LIMIT 60", [o]);
  return rows.map((s) => ({ id: s.id, tanggal_shift: s.tanggal_shift ?? null, dibuka_at: ts(s.dibuka_at), ditutup_at: ts(s.ditutup_at), fisik_akhir: nn(s.fisik_akhir), selisih: nn(s.selisih) }));
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
/** tutup_kas_outlet(...) → tutup_shift_aman → tutup_langsung: tutup kas harian outlet dari tablet. */
export async function tutupKasOutlet(k: Konteks, a: { p_sesi: string; p_device: string | null; p_kode?: string | null; p_pin?: string | null; p_aktual: number | null; p_catatan: string | null; p_pending: string[] | null }) {
  if (await satu(k, "SELECT 1 FROM pos_kas_internal__shift_baru WHERE sesi_id = ? AND selesai_at IS NULL", [a.p_sesi])) throw new GalatRpc("Gunakan Selesai & Serah Terima Shift atau Tutup Operasional");
  return tutupLangsung(k, a.p_sesi, a.p_device, a.p_aktual, a.p_catatan, a.p_pending);
}

/** pos_kas_internal.tutup_langsung(p_sesi, p_device, p_aktual, p_catatan, p_pending) */
export async function tutupLangsung(k: Konteks, sesi: string, device: string | null, aktual0: number | null, catatan: string | null, pending: string[] | null) {
  const a = { p_aktual: aktual0, p_catatan: catatan, p_pending: pending };
  const s = await satu(k, "SELECT * FROM sesi_kas WHERE id = ? FOR UPDATE", [sesi]);
  if (!s || !(await perangkatLangsung(k, s.outlet_id as string, device ?? undefined))) throw new GalatRpc("Kas bukan milik outlet akun ini");
  if (s.ditutup_at != null) return { ...(await kasRingkas(k, s.id as string)), aktual: nn(s.fisik_akhir), selisih: nn(s.selisih), pending: nn(s.pending_offline) };
  if (a.p_aktual == null || a.p_aktual < 0) throw new GalatRpc("Isi uang fisik termasuk modal");
  const pend = (a.p_pending ?? []).map((x) => { if (!UUID.test(x)) throw new GalatRpc(`invalid input syntax for type uuid: "${x}"`); return x.toLowerCase(); });
  if (pend.length > 1000 || pend.length !== new Set(pend).size) throw new GalatRpc("Daftar antrean tidak valid");
  const h = (await kasRingkas(k, s.id as string))!;
  for (const x of pend)
    if (!(await satu(k, "SELECT 1 FROM transaksi WHERE client_id = ?", [x]))) await k.c.query("INSERT IGNORE INTO matur_internal__pos_pending (client_id, sesi_id) VALUES (?, ?)", [x, s.id]);
  const n = Number((await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pending WHERE sesi_id = ?", [s.id]))!.n);
  const harus = Number(h.seharusnya), aktual = Number(a.p_aktual);
  await ubah(k, "sesi_kas", "id = ?", [s.id], { ditutup_at: new Date(), ditutup_oleh: k.uid, fisik_akhir: aktual, kas_seharusnya: harus, setoran: s.modal_laci == null ? null : aktual - Number(s.modal_laci),
    seharusnya: s.modal_laci == null ? null : harus - Number(s.modal_laci), selisih: aktual - harus, catatan_tutup: a.p_catatan == null ? null : [...a.p_catatan].slice(0, 1000).join(""), pending_offline: n, rekap_status: n > 0 ? "sementara" : "final" });
  await catatLog(k, "tutup_kas_pos_langsung", "sesi_kas", String(s.id), null, { ...h, aktual, catatan: a.p_catatan, pending: n });
  return { ...h, aktual, selisih: aktual - harus, pending: n };
}
