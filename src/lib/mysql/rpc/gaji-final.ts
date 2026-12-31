// M5a-3: buka/finalkan penggajian, ubah slip manual, rekening pribadi karyawan.
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { keJsonPg } from "./umum";
import { sisip, ubah } from "./tulis";
import { simpanDraftGaji } from "./gaji";

type Json = Record<string, unknown>;
const kelolaGaji = (k: Konteks) => punyaPeran(k, ["owner", "hrd"]);
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const tgl = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
/** teks JSON → bigint ala (x->>'k')::bigint */
function bigintTeks(v: unknown): number | null {
  if (v == null) return null;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type bigint: "${s}"`);
  return Number(s);
}
const intTeks = (v: unknown) => { const n = bigintTeks(v); return n; };
const boolTeks = (v: unknown) => { if (v == null) return null; const s = typeof v === "string" ? v : JSON.stringify(v); if (/^(t|true|y|yes|on|1)$/i.test(s.trim())) return true; if (/^(f|false|n|no|off|0)$/i.test(s.trim())) return false; throw new GalatRpc(`invalid input syntax for type boolean: "${s}"`); };

/** buka_penggajian(p_id) */
export async function bukaPenggajian(k: Konteks, a: { p_id: string | null }) {
  if (!(await kelolaGaji(k))) throw new GalatRpc("Hanya Owner/HRD");
  const g = await satu(k, "SELECT * FROM penggajian WHERE id = ? FOR UPDATE", [a.p_id]);
  if (g?.biaya_id != null) await ubah(k, "biaya_outlet", "id = ?", [g.biaya_id], { deleted_at: kini() });
  await ubah(k, "penggajian", "id = ?", [a.p_id], { status: "draft", final_at: null });
  return null;
}

/** matur_internal.finalkan_penggajian(p_id) */
async function finalkanInternal(k: Konteks, id: string) {
  if (!(await kelolaGaji(k))) throw new GalatRpc("Hanya Owner/HRD yang bisa memfinalkan gaji");
  const g = await satu(k, "SELECT * FROM penggajian WHERE id = ? FOR UPDATE", [id]);
  if (!g) throw new GalatRpc("Penggajian tidak ditemukan");
  const total = Number((await satu(k, `SELECT CAST(COALESCE(SUM(total), 0) + (SELECT COALESCE(SUM(qq.jumlah), 0) FROM kasbon_potongan qq JOIN slip_gaji s ON s.id = qq.slip_id WHERE s.penggajian_id = ?) AS CHAR) t
    FROM slip_gaji WHERE penggajian_id = ?`, [id, id]))!.t);
  if (total <= 0) throw new GalatRpc("Belum ada slip bernilai");
  const kat = (await satu(k, "SELECT id FROM kategori_biaya WHERE LOWER(nama) = 'biaya gaji' LIMIT 1"))?.id ?? null;
  let biaya: unknown = null;
  if (g.biaya_id != null) biaya = (await ubah(k, "biaya_outlet", "id = ?", [g.biaya_id], { jumlah: total, deleted_at: null }))[0]?.id ?? null;
  if (biaya == null) {
    const per = tgl(g.periode), y = Number(per.slice(0, 4)), m = Number(per.slice(5, 7));
    const akhir = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    biaya = (await sisip(k, "biaya_outlet", { mode: g.mode, outlet_id: g.outlet_id, tanggal: akhir, kategori_id: kat, jumlah: total,
      keterangan: `Gaji karyawan ${per.slice(5, 7)}/${per.slice(0, 4)} (penggajian)`, sumber: "pusat" })).id;
  }
  await ubah(k, "penggajian", "id = ?", [id], { status: "final", final_at: kini(), biaya_id: biaya });
  return total;
}

/** finalkan_penggajian(p_id) → total slip */
export async function finalkanPenggajian(k: Konteks, a: { p_id: string | null }) {
  if (k.uid == null || !(await kelolaGaji(k))) throw new GalatRpc("Hanya HRD/Owner");
  const g = await satu(k, "SELECT * FROM penggajian WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!g) throw new GalatRpc("Penggajian tidak ditemukan");
  const slip = await q(k, "SELECT id, total, hitungan_jam, jam_disetujui FROM slip_gaji WHERE penggajian_id = ?", [a.p_id]);
  for (const s of slip) {
    const h = jsonCol(s.hitungan_jam) as Json | null;
    const bl = intTeks(h?.belum_lengkap) ?? 0, ml = intTeks(h?.menit_lembur) ?? 0;
    if (bl > 0 || (ml > 0 && !(Number(s.jam_disetujui) === 1))) throw new GalatRpc("Lengkapi absensi dan setujui hitungan lembur sebelum final");
  }
  const jumlahSlip = async () => Number((await satu(k, "SELECT CAST(COALESCE(SUM(total), 0) AS CHAR) t FROM slip_gaji WHERE penggajian_id = ?", [a.p_id]))!.t);
  if (g.status === "final") return jumlahSlip();
  if (slip.some((s) => { const h = jsonCol(s.hitungan_jam); return h != null && typeof h === "object" && !Array.isArray(h) && Object.keys(h).length === 0; }))
    throw new GalatRpc("Hitung ulang gaji untuk menyertakan aturan jam dan kasbon");
  await finalkanInternal(k, a.p_id!);
  const hasil = await jumlahSlip();
  const kasbon = Number((await satu(k, "SELECT CAST(COALESCE(SUM(qq.jumlah), 0) AS CHAR) t FROM kasbon_potongan qq JOIN slip_gaji s ON s.id = qq.slip_id WHERE s.penggajian_id = ?", [a.p_id]))!.t);
  const bid = (await satu(k, "SELECT biaya_id FROM penggajian WHERE id = ?", [a.p_id]))?.biaya_id;
  if (bid != null) await ubah(k, "biaya_outlet", "id = ?", [bid], { jumlah: hasil + kasbon });
  return hasil;
}

/** ubah_manual_slip(p_slip, p_pendapatan, p_potongan) */
export async function ubahManualSlip(k: Konteks, a: { p_slip: string | null; p_pendapatan: unknown; p_potongan: unknown }) {
  if (k.uid == null || !(await kelolaGaji(k))) throw new GalatRpc("Hanya HRD/Owner");
  const g = await satu(k, "SELECT p.* FROM penggajian p JOIN slip_gaji x ON x.penggajian_id = p.id WHERE x.id = ? FOR UPDATE", [a.p_slip]);
  if (!g || g.status !== "draft") throw new GalatRpc("Slip bukan draft");
  const s = (await satu(k, "SELECT * FROM slip_gaji WHERE id = ?", [a.p_slip]))!;
  if (!Array.isArray(a.p_pendapatan) || !Array.isArray(a.p_potongan)) throw new GalatRpc("Komponen harus daftar");
  const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
  const manual = (arr: unknown[]) => {
    const out: Json[] = [];
    for (const x of arr) {
      const o = (x && typeof x === "object" && !Array.isArray(x) ? x : {}) as Json;
      const nm = teks(o.nama);
      if (!(nm != null && [...trimPg(nm)].length > 0)) continue;
      const j = bigintTeks(o.jumlah);
      if (!(j != null && j > 0)) continue;
      out.push({ nama: [...trimPg(nm)].slice(0, 60).join(""), jumlah: j, manual: true });
    }
    return out;
  };
  const pp = [...((jsonCol(s.pendapatan) as Json[]) ?? []).filter((x) => !(boolTeks(x?.manual) ?? false)), ...manual(a.p_pendapatan)];
  const pq = [...((jsonCol(s.potongan) as Json[]) ?? []).filter((x) => !(boolTeks(x?.manual) ?? false) && !(boolTeks(x?.kasbon) ?? false)), ...manual(a.p_potongan)];
  const semua = await q(k, "SELECT * FROM slip_gaji WHERE penggajian_id = ?", [g.id]);
  const rows = semua.map((x) => {
    const j = keJsonPg("slip_gaji", x);
    if (x.id === a.p_slip) return { ...j, pendapatan: pp, potongan: pq };
    return { ...j, potongan: ((jsonCol(x.potongan) as Json[]) ?? []).filter((z) => !(boolTeks(z?.kasbon) ?? false)) };
  });
  await simpanDraftGaji(k, { p_id: String(g.id), p_rows: rows.length ? rows : null });
  return null;
}

/** simpan_rekening_sendiri(p_bank, p_nomor, p_nama) */
export async function simpanRekeningSendiri(k: Konteks, a: { p_bank: string | null; p_nomor: string | null; p_nama: string | null }) {
  const uid = k.uid, nomor = (a.p_nomor ?? "").replace(/\s/g, "");
  if (uid == null || !(await satu(k, "SELECT 1 FROM pengguna u WHERE u.id = ? AND u.status = 'aktif' AND NOT u.akun_tablet", [uid]))
    || !(await satu(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran IN ('kasir','barista','spv')", [uid]))) throw new GalatRpc("Hanya rekening pribadi karyawan aktif");
  const bank = trimPg(a.p_bank ?? ""), nama = trimPg(a.p_nama ?? "");
  const pj = (x: string) => [...x].length;
  if (pj(bank) < 2 || pj(bank) > 80 || pj(nama) < 2 || pj(nama) > 120 || !/^[0-9]{6,34}$/.test(nomor)) throw new GalatRpc("Isi bank, nomor rekening 6–34 angka, dan nama pemilik");
  if (await satu(k, "SELECT 1 FROM gaji_staf WHERE pengguna_id = ? FOR UPDATE", [uid])) await ubah(k, "gaji_staf", "pengguna_id = ?", [uid], { bank, no_rekening: nomor, atas_nama: nama, updated_at: kini() }, "pengguna_id");
  else await sisip(k, "gaji_staf", { pengguna_id: uid, bank, no_rekening: nomor, atas_nama: nama }, { tanpaId: true });
  return null;
}
