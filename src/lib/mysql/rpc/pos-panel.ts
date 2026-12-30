// M2 batch L: panel_pos_admin — panel perangkat/sesi POS (matur_internal.panel_pos_perangkat + panel_pos_admin).
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { keJsonPg, peranDiOutlet, urutNama, waktuPgJson } from "./umum";
import { adminPosOutlet } from "./pos-akses";

type Json = Record<string, unknown>;
const ts = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const nn = (v: unknown) => (v == null ? null : Number(v));
const JENDELA = "dibuka_at > UTC_TIMESTAMP(6) - INTERVAL 7 DAY";

const outletJson = (o: Json) => ({ id: o.id, nama: o.nama, awal: nn(o.pos_awal_menit), offline: nn(o.pos_offline_menit), lat: nn(o.absen_lat), lng: nn(o.absen_lng), radius: nn(o.absen_radius_meter) });
async function anggota(k: Konteks, sid: unknown) {
  return (await q(k, "SELECT nama, gabung_at, keluar_at FROM pos_tim_anggota WHERE sesi_id = ? ORDER BY gabung_at, pengguna_id", [sid])).map((m) => ({ nama: m.nama, gabung_at: ts(m.gabung_at), keluar_at: ts(m.keluar_at) }));
}
const pindahMenunggu = async (k: Konteks, sid: unknown) =>
  Number((await satu(k, "SELECT COUNT(*) n FROM matur_internal__pos_pindah WHERE sesi_id = ? AND selesai_at IS NOT NULL AND bersih_at IS NULL", [sid]))!.n);
const sesiJson = async (k: Konteks, s: Json, lihatUang: boolean) => ({
  id: s.id, outlet_id: s.outlet_id, nama: s.nama_kasir ?? null, buka_at: ts(s.dibuka_at), batas_at: ts(s.batas_at), legacy: !Number(s.pos_tim), ditutup_at: ts(s.ditutup_at), status: s.rekap_status,
  pindah_menunggu: await pindahMenunggu(k, s.id), pending: nn(s.pending_offline),
  aktual: lihatUang ? (s.fisik_akhir != null ? Number(s.fisik_akhir) : s.setoran == null || s.modal_laci == null ? null : Number(s.setoran) + Number(s.modal_laci)) : null,
  selisih: lihatUang ? nn(s.selisih) : null,
});

/** matur_internal.panel_pos_admin() */
async function panelDasar(k: Konteks): Promise<Json> {
  const pusat = await punyaPeran(k, ["owner", "hrd", "admin_gudang"]);
  const semua = pusat || (await punyaPeran(k, ["finance"]));
  if (!k.uid || !(semua || (await punyaPeran(k, ["spv"])))) throw new GalatRpc("Tidak diizinkan");
  const staf: Json[] = [];
  if (pusat) {
    const rows = await q(k, `SELECT u.id, u.nama, u.email, u.status, p.kode, p.pin_hash IS NOT NULL ada_pin FROM pengguna u LEFT JOIN matur_internal__pos_pin p ON p.pengguna_id = u.id
      WHERE u.status <> 'dihapus' AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.peran IN ('kasir', 'barista', 'spv'))`);
    rows.sort((a, b) => urutNama(a.nama, b.nama));
    for (const u of rows) {
      const tugas = await q(k, "SELECT outlet_id, peran FROM penugasan WHERE pengguna_id = ? AND peran IN ('kasir', 'barista', 'spv') ORDER BY outlet_id, peran", [u.id]);
      staf.push({ id: u.id, nama: u.nama, email: u.email ?? null, status: u.status, kode: u.kode ?? null, ada_pin: Number(u.ada_pin) === 1, tugas: tugas.length ? tugas.map((t) => ({ outlet_id: t.outlet_id ?? null, peran: t.peran })) : null });
    }
  }
  const devices: Json[] = [];
  for (const d of await q(k, "SELECT * FROM pos_perangkat ORDER BY created_at DESC"))
    if (pusat || (await peranDiOutlet(k, d.outlet_id as string, ["spv"]))) devices.push(keJsonPg("pos_perangkat", d));
  const outlets: Json[] = [];
  const os = await q(k, "SELECT * FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL");
  os.sort((a, b) => urutNama(a.nama, b.nama));
  for (const o of os) if (semua || (await peranDiOutlet(k, o.id as string, ["spv"]))) outlets.push(outletJson(o));
  const sessions: Json[] = [];
  const pemilikUang = await punyaPeran(k, ["owner", "finance"]);
  for (const s of await q(k, `SELECT * FROM sesi_kas WHERE mode = 'asli' AND (ditutup_at IS NULL OR rekap_status = 'sementara' OR ${JENDELA}) ORDER BY dibuka_at DESC LIMIT 100`)) {
    const spv = await peranDiOutlet(k, s.outlet_id as string, ["spv"]);
    if (semua || spv) sessions.push({ ...(await sesiJson(k, s, pemilikUang || spv)), anggota: await anggota(k, s.id) });
  }
  return { pusat, staf, devices, outlets, sessions };
}

/** matur_internal.panel_pos_perangkat() */
async function panelPerangkat(k: Konteks): Promise<Json> {
  const admin = await punyaPeran(k, ["owner", "hrd", "admin_pusat", "admin_gudang"]);
  if (!k.uid || !(admin || (await punyaPeran(k, ["spv", "finance"])))) throw new GalatRpc("Tidak diizinkan");
  const base = (await punyaPeran(k, ["admin_pusat"])) && !(await punyaPeran(k, ["owner", "hrd", "admin_gudang", "spv", "finance"]))
    ? { pusat: false, staf: [], outlets: [], devices: [], sessions: [] } : await panelDasar(k);
  if (!admin) return { ...base, perangkat_admin: false, pindah: [] };
  const os = await q(k, "SELECT * FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL");
  os.sort((a, b) => urutNama(a.nama, b.nama));
  const devices: Json[] = [];
  for (const d of await q(k, `SELECT d.*, u.nama login_nama, s.id sesi_id_, p.nama pembuka_nama FROM pos_perangkat d LEFT JOIN pengguna u ON u.id = d.login_pengguna_id
      LEFT JOIN sesi_kas s ON s.perangkat_id = d.id AND s.ditutup_at IS NULL AND s.mode = 'asli' LEFT JOIN pengguna p ON p.id = s.kasir_id ORDER BY d.diubah_at DESC`)) {
    const op = await satu(k, "SELECT p.nama FROM matur_internal__pos_izin iz JOIN pengguna p ON p.id = iz.diverifikasi_oleh WHERE iz.perangkat_id = ? ORDER BY iz.mulai_at DESC, iz.id LIMIT 1", [d.id]);
    devices.push({ ...keJsonPg("pos_perangkat", d), login_nama: d.login_nama ?? null, operator_nama: op?.nama ?? null, sesi_id: d.sesi_id_ ?? null, pembuka_nama: d.pembuka_nama ?? null });
  }
  const lihat = await punyaPeran(k, ["owner", "admin_pusat"]);
  const sessions: Json[] = [];
  for (const s of await q(k, `SELECT s.*, u.nama pembuka_nama FROM (SELECT * FROM sesi_kas WHERE mode = 'asli' AND (ditutup_at IS NULL OR ${JENDELA}) ORDER BY dibuka_at DESC LIMIT 100) s
      LEFT JOIN pengguna u ON u.id = s.kasir_id ORDER BY s.dibuka_at DESC`))
    sessions.push({ ...(await sesiJson(k, s, lihat)), perangkat_id: s.perangkat_id ?? null, pembuka_nama: s.pembuka_nama ?? null, anggota: await anggota(k, s.id) });
  const pindah = (await q(k, `SELECT r.*, a.nama asal_nama, t.nama tujuan_nama, u.nama admin_nama FROM (SELECT * FROM matur_internal__pos_pindah ORDER BY diminta_at DESC LIMIT 100) r
      JOIN pos_perangkat a ON a.id = r.asal_id JOIN pos_perangkat t ON t.id = r.tujuan_id JOIN pengguna u ON u.id = r.admin_id ORDER BY r.diminta_at DESC`))
    .map((r) => ({ ...keJsonPg("matur_internal__pos_pindah", r), asal_nama: r.asal_nama, tujuan_nama: r.tujuan_nama, admin_nama: r.admin_nama }));
  return { ...base, perangkat_admin: true, devices, sessions, outlets: os.map(outletJson), pindah };
}

/** panel_pos_admin() */
export async function panelPosAdmin(k: Konteks) {
  let r = await panelPerangkat(k);
  if (await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('hrd', 'admin_gudang')", [k.uid])) {
    const ids = new Set<string>();
    for (const o of await q(k, "SELECT id FROM outlet")) if (await adminPosOutlet(k, o.id as string)) ids.add(o.id as string);
    const di = (x: unknown) => ids.has(String(x));
    const daftar = (v: unknown) => (Array.isArray(v) ? v : []) as Json[];
    r = { ...r, outlets: daftar(r.outlets).filter((x) => di(x.id)), devices: daftar(r.devices).filter((x) => di(x.outlet_id)), sessions: daftar(r.sessions).filter((x) => di(x.outlet_id)),
      staf: daftar(r.staf).filter((x) => daftar(x.tugas).some((t) => di(t.outlet_id))) };
    const sesiId = new Set(daftar(r.sessions).map((s) => String(s.id)));
    r = { ...r, pindah: daftar(r.pindah).filter((x) => sesiId.has(String(x.sesi_id))) };
  }
  const outletId = new Set(((r.outlets ?? []) as Json[]).map((x) => String(x.id)));
  const serah = (await q(k, `SELECT p.*, s.outlet_id, u.nama pic, v.nama sebelum, sh.nama shift FROM pos_serah_terima p JOIN sesi_kas s ON s.id = p.sesi_id JOIN pengguna u ON u.id = p.pic_id
      LEFT JOIN pengguna v ON v.id = p.pic_sebelum_id JOIN shift_outlet sh ON sh.id = p.shift_id WHERE p.mulai_at > UTC_TIMESTAMP(6) - INTERVAL 7 DAY ORDER BY p.mulai_at DESC`))
    .filter((p) => outletId.has(String(p.outlet_id)))
    .map((p) => ({ id: p.id, sesi_id: p.sesi_id, outlet_id: p.outlet_id, pic: p.pic, sebelum: p.sebelum ?? null, shift: p.shift, mulai_at: ts(p.mulai_at), selesai_at: ts(p.selesai_at), fisik: nn(p.fisik), seharusnya: nn(p.seharusnya), catatan: p.catatan }));
  return { ...r, serah };
}
