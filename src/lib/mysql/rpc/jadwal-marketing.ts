// M4c: port kelola_jadwal_harian (jadwal_internal.harian), laporan_marketing_diskon (promo_internal.marketing),
// analisis_penjualan (marketing_internal.analisis_penjualan).
import { createHash } from "node:crypto";
import { aturanTutupBuku, awalOp, GalatRpc, q, satu, tambahHari, tglOp, tglOpSql, type Konteks } from "./dasar";
import { kelolaSdm, punyaPeran } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, kunci, urutNama, waktuPgJson } from "./umum";
import { boolPg, tanggalPg, teks, uuidPg } from "./cast-pg";
import { hapus, sisip, ubah } from "./tulis";
import { akunting } from "./promo-baca";

type Json = Record<string, unknown>;
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const num = (v: unknown) => (v == null ? null : Number(v));
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const md5 = (s: string) => createHash("md5").update(s).digest("hex");
/** jsonb ->> */
const ambilTeks = (o: unknown, kk: string): string | null => { const v = objek(o) ? o[kk] : undefined; return v == null ? null : typeof v === "string" ? v : JSON.stringify(v); };
const urutTeks = (a: unknown, b: unknown) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : urutNama(a, b));
const JAM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

// ---------------------------------------------------------------- jadwal harian
/** kelola_jadwal_harian(p) → jadwal_internal.harian */
export async function kelolaJadwalHarian(k: Konteks, a: { p: unknown }) {
  return harian(k, a.p);
}

async function harian(k: Konteks, p: unknown): Promise<string | null> {
  const g = (kk: string) => (objek(p) ? p[kk] : undefined);
  const aksi = teks(g("aksi")), o = uuidPg(g("outlet_id")), jid = uuidPg(g("id")), uid = uuidPg(g("pengguna_id"));
  const d = tanggalPg(g("tanggal"));
  let sid = uuidPg(g("shift_id"));
  if (k.uid == null || !(await kelolaSdm(k, o))) throw new GalatRpc("Hanya Owner/HRD atau SPV outlet ini yang dapat mengelola jadwal");
  if (Buffer.byteLength(jsonbTeks(p)) > 100000) throw new GalatRpc("Data terlalu besar");
  await kunci(k, `sdm:${o}`);
  let j: Json | null = null, lama: Json | null = null, hasil: string | null = null;
  if (jid != null) {
    j = (await satu(k, "SELECT * FROM jadwal_shift WHERE id = ? AND outlet_id = ? FOR UPDATE", [jid, o])) ?? null;
    if (!j) throw new GalatRpc("Jadwal tidak ditemukan. Muat ulang");
    if (objek(p) && "versi" in p) {
      const v = teks(p.versi);
      if (v == null || !/^\s*[+-]?\d+\s*$/.test(v)) { if (v != null) throw new GalatRpc(`invalid input syntax for type integer: "${v}"`); throw new GalatRpc("Jadwal sudah berubah. Muat ulang sebelum mengedit"); }
      if (Number(v) !== Number(j.versi)) throw new GalatRpc("Jadwal sudah berubah. Muat ulang sebelum mengedit");
    }
    lama = keJsonPg("jadwal_shift", j);
  }
  const stafAktif = () => satu(k, "SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif' WHERE t.outlet_id = ? AND t.pengguna_id = ? AND t.peran IN ('kasir','barista','spv')", [o, uid]);
  const adaAbsen = (orang: unknown, tanggal: unknown) => satu(k, "SELECT 1 FROM absensi WHERE outlet_id = ? AND pengguna_id = ? AND tanggal = ?", [o, orang, tanggal]);
  const hhmm = (t: unknown) => String(t).slice(0, 5);
  if (aksi === "hapus") {
    if (!j) throw new GalatRpc("Pilih jadwal yang akan dihapus");
    await hapus(k, "jadwal_shift", "id = ?", [j.id]); hasil = String(j.id);
  } else if (aksi === "simpan" || aksi === "tambah") {
    if (d == null || uid == null) throw new GalatRpc("Tanggal dan orang wajib diisi");
    if (!(await stafAktif())) throw new GalatRpc("Pilih staf aktif yang bertugas di outlet ini");
    const sh = await satu(k, "SELECT * FROM shift_outlet WHERE id = ? AND outlet_id = ? AND induk_shift_id IS NULL", [sid, o]);
    if (!sh || !Number(sh.aktif)) throw new GalatRpc("Pilih template shift yang aktif");
    if (await satu(k, "SELECT 1 FROM pengajuan_izin WHERE pengguna_id = ? AND tanggal = ? AND status = 'disetujui'", [uid, d])) throw new GalatRpc("Staf sedang libur/izin/sakit pada tanggal pilihan");
    if (await satu(k, `SELECT 1 FROM jadwal_shift x JOIN shift_outlet sx ON sx.id = x.shift_id WHERE x.outlet_id = ? AND x.pengguna_id = ? AND x.tanggal = ? AND NOT (x.id <=> ?) AND COALESCE(sx.induk_shift_id, sx.id) = ?`, [o, uid, d, j?.id ?? null, sid]))
      throw new GalatRpc("Orang ini sudah terdaftar di shift dan tanggal tersebut");
    if (await adaAbsen(uid, d)) throw new GalatRpc("Tanggal tujuan sudah memiliki absensi staf tersebut");
    if (aksi === "simpan" && !j) throw new GalatRpc("Jadwal tidak ditemukan");
    if (!j) j = await sisip(k, "jadwal_shift", { outlet_id: o, shift_id: sid, pengguna_id: uid, tanggal: d, status: boolPg(g("terbit")) ? "terbit" : "draft", dibuat_oleh: k.uid });
    if (boolPg(g("khusus"))) {
      const mulai = teks(g("mulai")), selesai = teks(g("selesai"));
      if (mulai == null || selesai == null || !JAM.test(mulai) || !JAM.test(selesai) || mulai === selesai) throw new GalatRpc("Isi jam khusus mulai dan selesai yang berbeda");
      if (await satu(k, "SELECT 1 FROM absensi WHERE jadwal_id = ?", [j.id])) throw new GalatRpc("Jadwal sudah memiliki absensi");
      const ada = await satu(k, "SELECT id FROM shift_outlet WHERE khusus_jadwal_id = ?", [j.id]);
      const isi = { nama: `${sh.nama} (khusus)`, jam_mulai: `${mulai}:00`, jam_selesai: `${selesai}:00`, induk_shift_id: sh.id };
      if (ada) { await ubah(k, "shift_outlet", "id = ?", [ada.id], isi); sid = String(ada.id); }
      else sid = String((await sisip(k, "shift_outlet", { outlet_id: o, ...isi, min_orang: 0, urutan: sh.urutan, aktif: 0, khusus_jadwal_id: j.id })).id);
    }
    await ubah(k, "jadwal_shift", "id = ?", [j.id], { shift_id: sid, pengguna_id: uid, tanggal: d }); hasil = String(j.id);
  } else if (aksi === "tandai") {
    if (await adaAbsen(uid, d)) throw new GalatRpc("Staf sudah memiliki absensi pada tanggal ini");
    const jenis = teks(g("jenis"));
    if (jenis == null || !["libur", "izin", "sakit"].includes(jenis)) throw new GalatRpc("Pilih libur, izin atau sakit");
    if (!(await stafAktif())) throw new GalatRpc("Staf tidak bertugas di outlet ini");
    if (d == null) throw new GalatRpc("Tanggal wajib diisi");
    if (await satu(k, "SELECT 1 FROM pengajuan_izin WHERE pengguna_id = ? AND tanggal = ? AND status IN ('menunggu','disetujui')", [uid, d])) throw new GalatRpc("Sudah ada izin/libur pada tanggal ini");
    const al = teks(g("alasan")); const alt = al == null ? null : al.trim() === "" ? null : al.replace(/^ +| +$/g, "");
    hasil = String((await sisip(k, "pengajuan_izin", { outlet_id: o, pengguna_id: uid, jenis, tanggal: d, alasan: alt, status: "disetujui", diputus_oleh: k.uid, diputus_at: kini() })).id);
    await hapus(k, "jadwal_shift", "outlet_id = ? AND pengguna_id = ? AND tanggal = ?", [o, uid, d]);
  } else if (aksi === "libur_masuk" || aksi === "libur_ganti" || aksi === "libur_pindah") {
    if (d == null || uid == null) throw new GalatRpc("Tanggal dan staf wajib diisi");
    if (await adaAbsen(uid, d)) throw new GalatRpc("Tanggal ini sudah memiliki absensi");
    if (await satu(k, "SELECT 1 FROM jadwal_shift WHERE outlet_id = ? AND pengguna_id = ? AND tanggal = ?", [o, uid, d])) throw new GalatRpc("Staf sudah memiliki jadwal di tanggal ini. Muat ulang");
    if (await satu(k, "SELECT 1 FROM pengajuan_izin WHERE pengguna_id = ? AND tanggal = ? AND status IN ('menunggu','disetujui') AND (jenis <> 'libur' OR outlet_id <> ?)", [uid, d, o]))
      throw new GalatRpc("Staf memiliki izin/sakit atau libur outlet lain");
    await ubah(k, "pengajuan_izin", "outlet_id = ? AND pengguna_id = ? AND tanggal = ? AND jenis = 'libur' AND status IN ('menunggu','disetujui')", [o, uid, d], { status: "dibatalkan", diputus_oleh: k.uid, diputus_at: kini() });
    if (aksi === "libur_ganti") {
      if (!j || j.pengguna_id === uid || tgl(j.tanggal) !== d) throw new GalatRpc("Pilih jadwal rekan pada tanggal yang sama");
      if (await satu(k, "SELECT 1 FROM jadwal_shift WHERE outlet_id = ? AND pengguna_id = ? AND tanggal = ? AND id <> ?", [o, j.pengguna_id, d, j.id]))
        throw new GalatRpc("Rekan memiliki beberapa shift. Atur semua shift terlebih dahulu sebelum menukar libur");
      await harian(k, { aksi: "tandai", outlet_id: o, pengguna_id: j.pengguna_id, tanggal: d, jenis: "libur", alasan: "Pertukaran libur oleh pengelola" });
      const sh = await satu(k, "SELECT * FROM shift_outlet WHERE id = ?", [j.shift_id]);
      hasil = await harian(k, { aksi: "tambah", outlet_id: o, shift_id: sh ? (sh.induk_shift_id ?? sh.id) : null, pengguna_id: uid, tanggal: d, terbit: j.status === "terbit",
        khusus: sh ? sh.induk_shift_id != null : null, mulai: sh ? hhmm(sh.jam_mulai) : null, selesai: sh ? hhmm(sh.jam_selesai) : null });
    } else if (aksi === "libur_pindah") {
      if (!j || j.pengguna_id !== uid || tgl(j.tanggal) === d) throw new GalatRpc("Pilih tanggal kerja tujuan yang berbeda");
      if (await satu(k, "SELECT 1 FROM jadwal_shift WHERE outlet_id = ? AND pengguna_id = ? AND tanggal = ? AND id <> ?", [o, uid, j.tanggal, j.id]))
        throw new GalatRpc("Tanggal tujuan memiliki beberapa shift. Atur semua shift dahulu");
      const sh = await satu(k, "SELECT * FROM shift_outlet WHERE id = ?", [j.shift_id]);
      hasil = await harian(k, { aksi: "tambah", outlet_id: o, shift_id: sh ? (sh.induk_shift_id ?? sh.id) : null, pengguna_id: uid, tanggal: d, terbit: j.status === "terbit",
        khusus: sh ? sh.induk_shift_id != null : null, mulai: sh ? hhmm(sh.jam_mulai) : null, selesai: sh ? hhmm(sh.jam_selesai) : null });
      await harian(k, { aksi: "tandai", outlet_id: o, pengguna_id: uid, tanggal: tgl(j.tanggal), jenis: "libur", alasan: "Libur dipindahkan oleh pengelola" });
    } else {
      hasil = await harian(k, { aksi: "tambah", outlet_id: o, shift_id: sid, pengguna_id: uid, tanggal: d, terbit: boolPg(g("terbit")) ?? false });
    }
  } else throw new GalatRpc("Aksi jadwal tidak dikenal");
  await catatLog(k, `jadwal_harian_${aksi}`, "jadwal_shift", hasil, lama, p);
  return hasil;
}

// ---------------------------------------------------------------- laporan marketing diskon
/** laporan_marketing_diskon(o, d, s) → promo_internal.marketing */
export async function laporanMarketingDiskon(k: Konteks, a: { o: string | null; d: string | null; s: string | null }) {
  if (!(await akunting(k))) throw new GalatRpc("Hanya Accounting/Pusat");
  const { d, s } = a;
  if (d == null || s == null || s < d || (Date.parse(s) - Date.parse(d)) / 864e5 > 366) throw new GalatRpc("Pilih periode maksimal 366 hari");
  const aturan = await aturanTutupBuku(k);
  const rows = await q(k, `SELECT t.*, ot.nama outlet_nama, ${tglOpSql("t.created_at", aturan)} tgl_op_ FROM transaksi t JOIN outlet ot ON ot.id = t.outlet_id
    WHERE t.mode = 'asli' AND t.diskon > 0 ${a.o != null ? "AND t.outlet_id = ?" : ""}`, a.o != null ? [a.o] : []);
  const hasil: Json[] = [];
  for (const t of rows) {
    const tg = tgl(t.tgl_op_);
    if (tg < d || tg > s) continue;
    const snap = jsonCol(t.promo_snapshot) as Json | null;
    const sd = ambilTeks(snap, "diskon");
    const subsidiB = ambilTeks(snap, "subsidi");
    const items = (await q(k, "SELECT nama, qty, harga FROM item_transaksi it WHERE it.transaksi_id = ?", [t.id])).map((i) => ({ nama: i.nama, qty: num(i.qty), harga: num(i.harga) }));
    hasil.push({ id: t.id, nomor: num(t.nomor), waktu: waktu(t.created_at), tanggal: tg, outlet: t.outlet_nama, status: t.status, nama: ambilTeks(snap, "nama") ?? "Diskon manual",
      cakupan: ambilTeks(snap, "cakupan") ?? "item", nama_subsidi: ambilTeks(snap, "nama_subsidi"), subtotal: num(t.subtotal), total: num(t.total), diskon: num(t.diskon),
      subsidi: subsidiB != null && ["true", "t", "yes", "y", "on", "1"].includes(subsidiB.trim().toLowerCase()) ? num(sd) : 0,
      manual: Math.max(Number(t.diskon) - (sd == null ? 0 : Number(sd)), 0), catatan: t.catatan ?? null, alasan_void: t.void_alasan ?? null,
      operator: t.operator_nama ?? ((await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [t.dibuat_oleh]))?.nama ?? null), items });
  }
  return hasil.sort((x, y) => (String(x.waktu) < String(y.waktu) ? 1 : String(x.waktu) > String(y.waktu) ? -1 : 0));
}

// ---------------------------------------------------------------- analisis penjualan
/** jam WIB 'HH:MM:SS.ffffff' dari DATETIME UTC */
function jamWib(v: unknown) {
  const s = String(v).replace(" ", "T");
  const dt = new Date(`${s.slice(0, 19)}Z`).getTime() + 7 * 36e5;
  const frac = (s.split(".")[1] ?? "").padEnd(6, "0").slice(0, 6);
  return `${new Date(dt).toISOString().slice(11, 19)}.${frac}`;
}
function waktuPg(v: string | null, def: string) {
  const s = v == null || v === "" ? def : v.trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/);
  if (!m || Number(m[1]) > 24 || Number(m[2]) > 59 || Number(m[3] ?? 0) > 59) throw new GalatRpc(`invalid input syntax for type time: "${s}"`);
  return `${m[1].padStart(2, "0")}:${m[2]}:${m[3] ?? "00"}.${(m[4] ?? "").padEnd(6, "0")}`;
}
const isodow = (d: string) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };
const arrTeks = (v: unknown) => {
  if (!Array.isArray(v)) throw new GalatRpc(objek(v) ? "cannot extract elements from an object" : "cannot extract elements from a scalar");
  return v.map((z) => (z == null ? null : typeof z === "string" ? z : JSON.stringify(z)));
};

/** analisis_penjualan(p) → marketing_internal.analisis_penjualan */
export async function analisisPenjualan(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  const g = (kk: string) => (objek(p) ? p[kk] : undefined);
  const ot = teks(g("outlet")); const o = ot == null || ot === "" ? null : uuidPg(ot);
  const da = tanggalPg(g("dari")); let sa = tanggalPg(g("sampai"));
  const ja = waktuPg(teks(g("jam_mulai")), "00:00"), jb = waktuPg(teks(g("jam_selesai")), "00:00");
  const semua = boolPg(g("semua_jam")) ?? true;
  const bDiminta = sa;
  const aturan = await aturanTutupBuku(k);
  const kiniD = tglOp(new Date(), aturan);
  const ht = teks(g("halaman")); if (ht != null && !/^\s*[+-]?\d+\s*$/.test(ht)) throw new GalatRpc(`invalid input syntax for type integer: "${ht}"`);
  const halaman = ht == null ? 0 : Number(ht);
  if (k.uid == null || !(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid])) || !(await punyaPeran(k, ["owner", "admin_pusat", "finance", "hrd", "marketing"])))
    throw new GalatRpc("Tidak diizinkan");
  const outlets = await q(k, `SELECT x.id, x.nama FROM outlet x WHERE x.deleted_at IS NULL AND x.tampil_dashboard_pos AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = ?
    AND t.peran IN ('owner','admin_pusat','finance','hrd','marketing') AND (t.outlet_id IS NULL OR t.outlet_id = x.id))`, [k.uid]);
  const ids = outlets.map((x) => String(x.id));
  const daftar = [...outlets].sort((x, y) => urutTeks(x.nama, y.nama)).map((x) => ({ id: x.id, nama: x.nama }));
  if (o != null && !ids.includes(o)) throw new GalatRpc("Outlet tidak diizinkan");
  if (da == null || sa == null || sa < da || (Date.parse(sa) - Date.parse(da)) / 864e5 > 399 || halaman < 0 || halaman > 100000) throw new GalatRpc("Periode / halaman tidak valid (maksimal 400 hari)");
  const campaign = [...new Set(arrTeks(g("campaign_ids") ?? []))];
  if (campaign.length > 100) throw new GalatRpc("Maksimal 100 campaign");
  if (sa > kiniD) sa = kiniD;
  const hari = arrTeks(g("hari") ?? [1, 2, 3, 4, 5, 6, 7]).map((v) => { if (v == null || !/^\s*[+-]?\d+\s*$/.test(v)) throw new GalatRpc(`invalid input syntax for type integer: "${v}"`); return Number(v); });
  if (hari.length === 0 || !hari.every((h) => h >= 1 && h <= 7)) throw new GalatRpc("Pilih hari yang valid");
  if (!semua && ja === jb) throw new GalatRpc("Jam awal dan akhir tidak boleh sama");
  const sin = ids.length ? await q(k, `SELECT outlet_id, revisi FROM sinyal_dashboard s WHERE s.outlet_id IN (?) ${o != null ? "AND s.outlet_id = ?" : ""} ORDER BY outlet_id`, [ids, ...(o != null ? [o] : [])]) : [];
  const sidik = md5(sin.map((s) => `${s.outlet_id}:${s.revisi}`).join(","));
  const ps = teks(g("sidik"));
  if (ps != null && ps !== sidik) throw new GalatRpc("Data berubah. Tampilkan ulang sebelum mengunduh agar data konsisten.");
  const kanal = teks(g("kanal")) ?? "";
  const tx = ids.length ? await q(k, `SELECT t.id, t.created_at, t.nomor, t.outlet_id, t.subtotal, t.diskon, t.total, CAST(t.kanal AS CHAR) kanal, t.sumber_penjualan, t.promo_snapshot, ${tglOpSql("t.created_at", aturan)} tanggal
    FROM transaksi t WHERE t.outlet_id IN (?) ${o != null ? "AND t.outlet_id = ?" : ""} AND t.mode = 'asli' AND t.status = 'lunas' AND t.created_at >= ? AND t.created_at < ?
    ${kanal !== "" ? "AND CAST(t.kanal AS BINARY) = CAST(? AS BINARY)" : ""}`,
  [ids, ...(o != null ? [o] : []), awalOp(da, aturan), awalOp(tambahHari(sa, 1), aturan), ...(kanal !== "" ? [kanal] : [])]) : [];
  type T = Json & { tanggal: string; jam: string; snap: Json | null; sumber: Json | null };
  const dasar: T[] = tx.map((t) => ({ ...t, tanggal: tgl(t.tanggal), jam: jamWib(t.created_at), snap: jsonCol(t.promo_snapshot) as Json | null, sumber: jsonCol(t.sumber_penjualan) as Json | null }))
    .filter((t) => hari.includes(isodow(t.tanggal)));
  const promo = teks(g("promo")) ?? "";
  const hanya = boolPg(g("hanya_campaign")) ?? false;
  const idCampaign = (t: T) => ambilTeks(t.snap, "id") ?? ambilTeks(t.snap, "promo_id");
  const masukCampaign = (t: T) => campaign.length === 0 || (idCampaign(t) != null && campaign.includes(idCampaign(t)));
  const cocok = dasar.filter((t) => (semua || (t.sumber == null && (ja < jb ? t.jam >= ja && t.jam < jb : t.jam >= ja || t.jam < jb)))
    && (promo === "" || ambilTeks(t.snap, "id") === promo || ambilTeks(t.snap, "promo_id") === promo)
    && (!hanya || (t.snap != null && masukCampaign(t))));
  const urutWaktu = (x: T, y: T) => (String(x.created_at) < String(y.created_at) ? -1 : String(x.created_at) > String(y.created_at) ? 1 : String(x.id) < String(y.id) ? -1 : 1);
  const idsT = cocok.map((t) => String(t.id));
  const items = idsT.length ? await q(k, "SELECT id, transaksi_id, nama, qty FROM item_transaksi WHERE transaksi_id IN (?) ORDER BY id", [idsT]) : [];
  const perT = new Map<string, Json[]>(); for (const i of items) perT.set(String(i.transaksi_id), [...(perT.get(String(i.transaksi_id)) ?? []), i]);
  const qtyItem = (t: T) => { const xs = perT.get(String(t.id)) ?? []; return xs.length ? xs.reduce((s, i) => s + Number(i.qty), 0) : null; };
  const qtyT = (t: T) => { const qs = ambilTeks(t.sumber, "qty"); return qs != null ? Number(qs) : qtyItem(t); };
  const sum = (xs: T[], f: (t: T) => number | null) => xs.reduce((s, t) => s + (f(t) ?? 0), 0);
  const diskonPromo = (t: T) => { const v = ambilTeks(t.snap, "diskon"); return v == null ? 0 : Number(v); };
  const nama = new Map((await q(k, "SELECT id, nama FROM outlet")).map((x) => [String(x.id), x.nama]));
  const baris = [...cocok].sort(urutWaktu).slice(halaman * 500, halaman * 500 + 500).map((t) => {
    const xs = perT.get(String(t.id)) ?? [];
    return { id: t.id, waktu: waktu(t.created_at), tanggal: t.tanggal, nomor: num(t.nomor), outlet: nama.get(String(t.outlet_id)) ?? null, kanal: t.kanal,
      item: ambilTeks(t.sumber, "products") ?? (xs.length ? xs.map((i) => (i.qty == null || i.nama == null ? null : `${Number(i.qty)}x ${i.nama}`)).filter((z) => z != null).join(", ") || null : null),
      qty: qtyT(t), tanpa_jam: t.sumber != null, kotor: num(t.subtotal), diskon: num(t.diskon), bersih: num(t.total), promo: ambilTeks(t.snap, "nama"), diskon_promo: diskonPromo(t), cakupan: ambilTeks(t.snap, "cakupan") };
  });
  let jumlahHari = 0;
  for (let d = da; d <= sa; d = tambahHari(d, 1)) if (hari.includes(isodow(d))) jumlahHari++;
  const nol = halaman === 0;
  let promoPilihan: Json[] | null = null, camp: Json[] | null = null, campMenu: Json[] | null = null, ringkasan: Json | null = null, harian2: Json[] | null = null;
  if (nol) {
    const rs = await q(k, "SELECT * FROM promo_internal__promo");
    promoPilihan = [];
    for (const r of rs) {
      const oids = (jsonCol(r.outlet_ids) as string[] | null) ?? [];
      const semuaO = Number(r.semua_outlet) === 1;
      if (!(semuaO || oids.some((x) => ids.includes(x)))) continue;
      if (!(o == null || semuaO || oids.includes(o))) continue;
      const iris = semuaO ? ids : [...new Set(oids.filter((x) => ids.includes(x)))];
      promoPilihan.push({ id: r.id, nama: r.nama, mulai: r.mulai == null ? null : tgl(r.mulai), selesai: r.selesai == null ? null : tgl(r.selesai), hari: jsonCol(r.hari) ?? null, slot: jsonCol(r.slot) ?? null,
        kanal_ids: jsonCol(r.kanal_ids) ?? null, outlet_ids: iris.length ? iris : semuaO ? null : [], kuota: num(r.kuota), per_menu: r.per_menu == null ? null : Number(r.per_menu) === 1,
        bersama: r.bersama == null ? null : Number(r.bersama) === 1, aktif: r.aktif == null ? null : Number(r.aktif) === 1 });
    }
    promoPilihan.sort((x, y) => (x.mulai === y.mulai ? urutTeks(x.nama, y.nama) : x.mulai == null ? -1 : y.mulai == null ? 1 : String(x.mulai) < String(y.mulai) ? 1 : -1));
    const cp = cocok.filter((t) => t.snap != null && masukCampaign(t));
    const grup = new Map<string | null, T[]>(); for (const t of cp) grup.set(idCampaign(t), [...(grup.get(idCampaign(t)) ?? []), t]);
    const maksNama = (xs: T[]) => xs.map((t) => ambilTeks(t.snap, "nama")).reduce<string | null>((m, x) => (x == null ? m : m == null || urutNama(x, m) > 0 ? x : m), null);
    camp = [...grup].map(([id, xs]) => ({ id, nama: maksNama(xs), trx: xs.length, kotor: sum(xs, (t) => Number(t.subtotal)), bersih: sum(xs, (t) => Number(t.total)), diskon: sum(xs, diskonPromo), qty: sum(xs, qtyT) }))
      .sort((x, y) => urutTeks(x.nama, y.nama));
    const gm = new Map<string, { campaign: string | null; xs: T[]; menu: unknown; qty: number }>();
    for (const t of cp) for (const i of perT.get(String(t.id)) ?? []) {
      const kk = JSON.stringify([idCampaign(t), i.nama]); const v = gm.get(kk) ?? { campaign: idCampaign(t), xs: [], menu: i.nama, qty: 0 };
      v.xs.push(t); v.qty += Number(i.qty); gm.set(kk, v);
    }
    campMenu = [...gm.values()].map((v) => ({ campaign: v.campaign, nama: maksNama(v.xs), menu: v.menu, qty: v.qty })).sort((x, y) => urutTeks(x.campaign, y.campaign) || urutTeks(x.menu, y.menu));
    const pr = cocok.filter((t) => t.snap != null);
    ringkasan = { trx: cocok.length, kotor: sum(cocok, (t) => Number(t.subtotal)), diskon: sum(cocok, (t) => Number(t.diskon)), bersih: sum(cocok, (t) => Number(t.total)),
      promo_trx: pr.length, promo_bersih: sum(pr, (t) => Number(t.total)), promo_diskon: sum(cocok, (t) => (ambilTeks(t.snap, "diskon") == null ? null : Number(ambilTeks(t.snap, "diskon")))),
      qty: sum(cocok, qtyT), tanpa_qty: cocok.filter((t) => ambilTeks(t.sumber, "qty") == null && !(perT.get(String(t.id)) ?? []).length).length };
    const hm = new Map<string, T[]>(); for (const t of cocok) hm.set(t.tanggal, [...(hm.get(t.tanggal) ?? []), t]);
    harian2 = [...hm].sort(([x], [y]) => (x < y ? -1 : 1)).map(([tanggal, xs]) => ({ tanggal, trx: xs.length, bersih: sum(xs, (t) => Number(t.total)), diskon: sum(xs, (t) => Number(t.diskon)) }));
  }
  return {
    outlet: daftar, sidik, jumlah: cocok.length, tanpa_jam: semua ? 0 : dasar.filter((t) => t.sumber != null).length, hari: jumlahHari,
    periode: { diminta_sampai: bDiminta, efektif_sampai: sa >= da ? sa : null, hari_ini: kiniD, belum_selesai: bDiminta! >= kiniD },
    promo_pilihan: promoPilihan, campaign: camp, campaign_menu: campMenu, ringkasan, harian: harian2, baris,
  };
}
