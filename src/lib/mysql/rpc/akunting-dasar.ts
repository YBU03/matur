// M4a: port atur_tabel_harian, tambah/ganti_nama_kategori_biaya, simpan/hapus_laporan_internal, karyawan_laporan, periode_laporan, jam_penjualan_tanggal.
import { catatOutlet } from "../siaran";
import { aturanTutupBuku, awalOp, GalatRpc, keUtcMikro, q, satu, tambahHari, tglOp, tglOpSql, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, peranDiOutlet, urutNama, waktuPgJson } from "./umum";
import { tanggalPg, teks, uuidPg } from "./cast-pg";
import { samaJsonb, validasiReimburse } from "./laporan-mitra";

type Json = Record<string, unknown>;
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const kiri = (s: string, n: number) => [...s].slice(0, n).join("");
const panjang = (s: string) => [...s].length;
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const waktu = (v: unknown) => (v == null ? null : waktuPgJson(String(v)));
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const jenisJson = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "object" ? "object" : typeof v);
const AKUNTING = ["owner", "admin_pusat", "finance"];

/** atur_tabel_harian(p_susunan) */
export async function aturTabelHarian(k: Konteks, a: { p_susunan?: unknown }) {
  const s = a.p_susunan === undefined ? null : a.p_susunan;
  if (!(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  if (jenisJson(s ?? {}) !== "object" || (s != null && panjang(jsonbTeks(s)) > 20000)) throw new GalatRpc("Susunan kolom tidak valid");
  const ambil = (kk: string, d: unknown) => (objek(s) && kk in s ? s[kk] : d);
  const nilai = { urutan: ambil("urutan", []), sembunyi: ambil("sembunyi", []), tampil: ambil("tampil", []), lebar: ambil("lebar", {}) };
  await k.c.query("UPDATE perusahaan SET tabel_harian = ? WHERE id IS NOT NULL", [JSON.stringify(nilai)]);
  await catatLog(k, "atur_tabel_harian", "perusahaan", null, null, s);
  await catatOutlet(k, null, ["perusahaan"]);
  return null;
}

async function namaBentrok(k: Konteks, n: string, kecuali: string | null) {
  const semua = await q(k, "SELECT id, nama FROM kategori_biaya");
  return semua.some((r) => String(r.nama).toLowerCase() === n.toLowerCase() && r.id !== kecuali);
}

/** ganti_nama_kategori_biaya(p_id, p_nama) */
export async function gantiNamaKategoriBiaya(k: Konteks, a: { p_id: string | null; p_nama: string | null }) {
  const n = kiri(trimPg(a.p_nama ?? ""), 60);
  if (!(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  if (panjang(n) < 3) throw new GalatRpc("Nama kategori minimal 3 huruf");
  const lama = (await satu(k, "SELECT nama FROM kategori_biaya WHERE id = ? FOR UPDATE", [uuidPg(a.p_id)]))?.nama ?? null;
  if (lama == null) throw new GalatRpc("Kategori tidak ditemukan");
  if (await namaBentrok(k, n, a.p_id)) throw new GalatRpc(`Kategori "${n}" sudah ada`);
  await k.c.query("UPDATE kategori_biaya SET nama = ? WHERE id = ?", [n, a.p_id]);
  await catatLog(k, "ganti_nama_kategori_biaya", "kategori_biaya", a.p_id, { nama: lama }, { nama: n });
  await catatOutlet(k, null, ["kategori_biaya"]);
  return null;
}

/** tambah_kategori_biaya(p_nama, p_grup) */
export async function tambahKategoriBiaya(k: Konteks, a: { p_nama: string | null; p_grup: string | null }) {
  const n = kiri(trimPg(a.p_nama ?? ""), 60);
  const g = a.p_grup == null || a.p_grup === "" ? "beban" : a.p_grup;
  if (!(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  if (panjang(n) < 3) throw new GalatRpc("Nama kategori minimal 3 huruf");
  if (!["hpp", "beban", "lain"].includes(g)) throw new GalatRpc("Grup tidak valid");
  if (await namaBentrok(k, n, null)) throw new GalatRpc(`Kategori "${n}" sudah ada`);
  const maks = (await satu(k, "SELECT MAX(urutan) m FROM kategori_biaya WHERE CAST(grup AS BINARY) = CAST(? AS BINARY)", [g]))?.m;
  const urutan = (maks == null ? (g === "hpp" ? 100 : g === "lain" ? 200 : 0) : Number(maks)) + 1;
  const id = (await satu(k, "SELECT UUID() id"))!.id as string;
  await k.c.query("INSERT INTO kategori_biaya (id, nama, grup, urutan, harian) VALUES (?, ?, ?, ?, 1)", [id, n, g, urutan]);
  await catatLog(k, "tambah_kategori_biaya", "kategori_biaya", id, null, { nama: n, grup: g });
  await catatOutlet(k, null, ["kategori_biaya"]);
  return id;
}

/** laporan_reimburse_internal.jaga() + audit() untuk laporan_internal. */
async function jagaReimburseInternal(k: Konteks, baru: Json, lama: Json | null) {
  const d = jsonCol(baru.snapshot) as Json | null;
  const prev = lama ? (jsonCol(lama.snapshot) as Json | null) : null;
  const ambilR = (x: Json | null) => { const v = objek(x) ? x.reimburse : undefined; return v === undefined || v === null ? [] : v; };
  const kini2 = ambilR(d), dulu = ambilR(prev);
  if (!samaJsonb(kini2, []) || !samaJsonb(kini2, dulu)) {
    if (!k.uid || !(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Reimburse hanya dikelola Akunting/Pusat");
    validasiReimburse(objek(d) ? d : {});
    const isian = jsonCol(baru.isian) as Json | null;
    const ir = objek(isian) && isian.reimburse !== undefined ? isian.reimburse : [];
    if (!samaJsonb(ir, kini2)) throw new GalatRpc("Rincian draft dan laporan reimburse berbeda");
  }
}
async function auditReimburseInternal(k: Konteks, baru: Json, lama: Json | null) {
  const r = (x: unknown) => { const s = jsonCol(x) as Json | null; const v = objek(s) ? s.reimburse : undefined; return v === undefined ? [] : v; };
  const sesudah = r(baru.snapshot); const sebelum = lama ? r(lama.snapshot) : [];
  if (!samaJsonb(sesudah, sebelum ?? [])) {
    const per = tgl(baru.periode);
    await catatLog(k, "revisi_reimburse", "laporan_internal", `${baru.outlet_id}:${per}`, sebelum ?? [], { rincian: sesudah, periode: per, outlet_id: baru.outlet_id });
  }
}

/** simpan_laporan_internal(p_data, p_versi) — SECURITY INVOKER; RLS laporan_internal = owner/admin_pusat/finance. */
export async function simpanLaporanInternal(k: Konteks, a: { p_data: unknown; p_versi: string | null }) {
  const d = a.p_data;
  const g = (kk: string) => (objek(d) ? d[kk] : undefined);
  const o = uuidPg(g("outlet_id")), p = tanggalPg(g("periode"));
  if (k.uid == null || !(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Tidak diizinkan");
  const snap = g("snapshot");
  const so = uuidPg(objek(snap) ? snap.outlet_id : undefined), sp = tanggalPg(objek(snap) ? snap.periode : undefined);
  if ((so != null && o != null && so !== o) || (sp != null && p != null && sp !== p)) throw new GalatRpc("Outlet/periode tidak cocok");
  const buka = keUtcMikro(teks(g("buka_at")));
  const baru: Json = { outlet_id: o, periode: p, sumber: teks(g("sumber")), isian: g("isian") ?? null, baseline: g("baseline") ?? null, snapshot: g("snapshot") ?? null,
    alasan: teks(g("alasan")) ?? "", buka_at: buka, updated_at: kini(), updated_by: k.uid };
  const versi = a.p_versi == null ? null : keUtcMikro(a.p_versi);
  // Urutan PostgreSQL: trigger BEFORE INSERT → NOT NULL → ON CONFLICT (… WHERE versi) → trigger BEFORE UPDATE.
  await jagaReimburseInternal(k, baru, null);
  for (const kk of ["outlet_id", "periode", "sumber", "isian", "baseline"] as const) if (baru[kk] == null) throw new GalatRpc(`null value in column "${kk}" of relation "laporan_internal" violates not-null constraint`);
  const lama = await satu(k, "SELECT * FROM laporan_internal WHERE outlet_id = ? AND periode = ? FOR UPDATE", [o, p]);
  if (lama && (versi == null || String(lama.updated_at) !== versi)) throw new GalatRpc("Draft sudah diubah pengguna lain. Muat ulang sebelum menyimpan.");
  if (lama) await jagaReimburseInternal(k, baru, lama);
  const js = (v: unknown) => (v == null ? null : JSON.stringify(v));
  if (lama) await k.c.query("UPDATE laporan_internal SET sumber = ?, isian = ?, baseline = ?, snapshot = ?, alasan = ?, buka_at = ?, updated_at = ?, updated_by = ? WHERE outlet_id = ? AND periode = ?",
    [baru.sumber, js(baru.isian), js(baru.baseline), js(baru.snapshot), baru.alasan, buka, baru.updated_at, k.uid, o, p]);
  else await k.c.query("INSERT INTO laporan_internal (outlet_id, periode, sumber, isian, baseline, snapshot, alasan, buka_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [o, p, baru.sumber, js(baru.isian), js(baru.baseline), js(baru.snapshot), baru.alasan, buka, baru.updated_at, k.uid]);
  await auditReimburseInternal(k, baru, lama ?? null);
  await catatOutlet(k, o, ["laporan_internal"]);
  return waktuPgJson(String(baru.updated_at));
}

/** hapus_laporan_internal(p_outlet, p_periode, p_versi) */
export async function hapusLaporanInternal(k: Konteks, a: { p_outlet: string | null; p_periode: string | null; p_versi: string | null }) {
  if (k.uid == null || !(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Hanya Owner, Admin Pusat, atau Finance");
  const d = await satu(k, "SELECT * FROM laporan_internal WHERE outlet_id = ? AND periode = ? FOR UPDATE", [a.p_outlet, a.p_periode]);
  if (!d) throw new GalatRpc("Draft sudah tidak ada. Muat ulang halaman.");
  if (a.p_versi != null && String(d.updated_at) !== keUtcMikro(a.p_versi)) throw new GalatRpc("Draft sudah diubah pengguna lain. Muat ulang sebelum menghapus.");
  await catatLog(k, "hapus_laporan_internal", "laporan_internal", `${a.p_outlet}|${a.p_periode}`, keJsonPg("laporan_internal", d), { dihapus: true, laporan_resmi_tetap: true });
  await k.c.query("DELETE FROM laporan_internal WHERE outlet_id = ? AND periode = ?", [a.p_outlet, a.p_periode]);
  await catatOutlet(k, a.p_outlet, ["laporan_internal"]);
  return null;
}

const bulanBerikut = (d: string) => { const [y, m] = d.split("-").map(Number); return m === 12 ? `${y + 1}-01-${d.slice(8, 10)}` : `${y}-${String(m + 1).padStart(2, "0")}-${d.slice(8, 10)}`; };

/** karyawan_laporan(p_outlet, p_periode) → setof (nama) */
export async function karyawanLaporan(k: Konteks, a: { p_outlet: string | null; p_periode: string | null }) {
  if (k.uid == null || !(await punyaPeran(k, AKUNTING))) throw new GalatRpc("Tidak diizinkan");
  const p = a.p_periode;
  if (p == null) return [];
  // p_periode + interval '1 month' (tanggal akhir bulan dipotong seperti PostgreSQL)
  const [y, m, dd] = p.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const akhirBulan = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const sampai = `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(dd, akhirBulan)).padStart(2, "0")}`;
  const hist = await q(k, `SELECT DISTINCT p.nama FROM (SELECT j.pengguna_id FROM jadwal_shift j WHERE j.outlet_id = ? AND j.status = 'terbit' AND j.tanggal >= ? AND j.tanggal < ?
      UNION SELECT a.pengguna_id FROM absensi a WHERE a.outlet_id = ? AND a.tanggal >= ? AND a.tanggal < ?) s JOIN pengguna p ON p.id = s.pengguna_id`, [a.p_outlet, p, sampai, a.p_outlet, p, sampai]);
  let nama = hist.map((r) => r.nama as string | null);
  const kiniBulan = tglOp(new Date(), await aturanTutupBuku(k)).slice(0, 8) + "01";
  if (hist.length === 0 && p === kiniBulan)
    nama = nama.concat((await q(k, "SELECT nama FROM karyawan k WHERE k.outlet_id = ? AND k.mode = 'asli' AND k.status = 'aktif' AND k.deleted_at IS NULL", [a.p_outlet])).map((r) => r.nama as string | null));
  const unik = [...new Set(nama)];
  return unik.sort((x, y2) => (x == null ? (y2 == null ? 0 : 1) : y2 == null ? -1 : urutNama(x, y2))).map((n) => ({ nama: n }));
}

/** periode_laporan(p_outlet) → setof (periode, laporan_id, buka_at, disetujui, terbuka, ada_draft, sumber) */
export async function periodeLaporan(k: Konteks, a: { p_outlet: string | null }) {
  const o = a.p_outlet;
  if (k.uid == null || !((await punyaPeran(k, AKUNTING)) || (o != null && (await peranDiOutlet(k, o, ["mitra"]))) || ((await punyaPeran(k, ["manajer_area"])) && (await bolehOutlet(k, o)))))
    throw new GalatRpc("Tidak diizinkan");
  const aturan = await aturanTutupBuku(k);
  const bulan = (kol: string) => `DATE_FORMAT(${kol}, '%Y-%m-01')`;
  const r = await q(k, `SELECT DISTINCT CAST(d AS CHAR) d FROM (
      SELECT l.periode d FROM laporan_bulanan l WHERE l.outlet_id = ? AND l.mode = 'asli' AND l.deleted_at IS NULL
      UNION SELECT i.periode FROM laporan_internal i WHERE i.outlet_id = ?
      UNION SELECT ${bulan(tglOpSql("t.created_at", aturan))} FROM transaksi t WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas'
      UNION SELECT ${bulan("b.tanggal")} FROM biaya_outlet b WHERE b.outlet_id = ? AND b.mode = 'asli' AND b.deleted_at IS NULL
      UNION SELECT ${bulan("m.tanggal")} FROM penjualan_manual m WHERE m.outlet_id = ? AND m.mode = 'asli' AND m.deleted_at IS NULL
      UNION SELECT ${bulan("k.diterima_at + INTERVAL 7 HOUR")} FROM kiriman k WHERE k.outlet_id = ? AND k.mode = 'asli' AND k.status = 'diterima') x`, [o, o, o, o, o, o]);
  const set = new Set(r.map((x) => (x.d == null ? null : tgl(x.d))));
  set.add(tglOp(new Date(), aturan).slice(0, 8) + "01");
  set.delete(null);
  const daftar = [...set as Set<string>].sort().reverse();
  const nowMikro = kini();
  const hasil = [];
  for (const d of daftar) {
    const l = await satu(k, "SELECT id, mitra_disetujui, mitra_buka_at FROM laporan_bulanan WHERE outlet_id = ? AND periode = ? AND mode = 'asli' AND deleted_at IS NULL", [o, d]);
    const i = await satu(k, "SELECT outlet_id, buka_at, sumber FROM laporan_internal WHERE outlet_id = ? AND periode = ?", [o, d]);
    const setuju = l ? (l.mitra_disetujui == null ? null : Number(l.mitra_disetujui) === 1) : null;
    const buka = setuju ? l!.mitra_buka_at : i?.buka_at ?? null;
    const terbuka = setuju == null ? false : setuju && l!.mitra_buka_at == null ? null : setuju && String(l!.mitra_buka_at) <= nowMikro;
    hasil.push({ periode: d, laporan_id: l?.id ?? null, buka_at: waktu(buka), disetujui: setuju ?? false, terbuka: terbuka ?? false, ada_draft: i != null, sumber: i?.sumber ?? "otomatis" });
  }
  return hasil;
}

/** jam_penjualan_tanggal(p_outlet, p_dari, p_sampai, p_mode) — invoker: RLS transaksi/outlet = boleh_outlet. */
export async function jamPenjualanTanggal(k: Konteks, a: { p_outlet: string | null; p_dari: string | null; p_sampai: string | null; p_mode?: string | null }) {
  const mode = a.p_mode === undefined ? "asli" : a.p_mode;
  if (k.uid == null || a.p_dari == null || a.p_sampai == null || mode == null) return { cells: [], tanpa_jam: 0 };
  const aturan = await aturanTutupBuku(k);
  const tx = await q(k, `SELECT ${tglOpSql("tr.created_at", aturan)} tgl, HOUR(tr.created_at + INTERVAL 7 HOUR) jam, tr.sumber_penjualan, tr.outlet_id FROM transaksi tr
    WHERE tr.status = 'lunas' AND tr.mode = ? ${a.p_outlet != null ? "AND tr.outlet_id = ?" : ""} AND tr.created_at >= ? AND tr.created_at < ?`,
  [mode, ...(a.p_outlet != null ? [a.p_outlet] : []), awalOp(a.p_dari, aturan), awalOp(tambahHari(a.p_sampai, 1), aturan)]);
  const boleh = new Map<string, boolean>();
  const lolos: Json[] = [];
  for (const t of tx) {
    const d = tgl(t.tgl);
    if (d < a.p_dari || d > a.p_sampai) continue;
    const oid = String(t.outlet_id);
    if (!boleh.has(oid)) {
      let ok = await bolehOutlet(k, oid);
      if (ok && a.p_outlet == null) ok = !!(await satu(k, "SELECT 1 FROM outlet o WHERE o.id = ? AND o.tampil_dashboard_pos", [oid])) && (await bolehOutlet(k, oid));
      boleh.set(oid, ok);
    }
    if (boleh.get(oid)) lolos.push({ ...t, tgl: d });
  }
  const m = new Map<string, { tgl: string; jam: number; trx: number }>();
  for (const t of lolos.filter((x) => x.sumber_penjualan == null)) {
    const kk = `${t.tgl}|${t.jam}`; const c = m.get(kk) ?? { tgl: String(t.tgl), jam: Number(t.jam), trx: 0 }; c.trx++; m.set(kk, c);
  }
  const cells = [...m.values()].sort((x, y) => (x.tgl < y.tgl ? -1 : x.tgl > y.tgl ? 1 : x.jam - y.jam));
  return { cells, tanpa_jam: lolos.filter((x) => x.sumber_penjualan != null).length };
}
