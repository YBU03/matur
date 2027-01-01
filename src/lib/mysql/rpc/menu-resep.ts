// M3b: port atur_resep_menu, atur_varian_menu (menu_internal), atur_rumus_hpp, tambah_hpp.
import { catatOutlet } from "../siaran";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog } from "./umum";
import { bigintPg, boolPg, numericPg, teks, uuidPg } from "./cast-pg";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const trimPg = (s: string | null) => (s == null ? null : s.replace(/^ +| +$/g, ""));
const panjang = (s: string) => [...s].length;
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const ambil = (v: unknown, kunci: string) => (objek(v) ? v[kunci] : undefined);
const jsonTipe = (v: unknown) => (v === undefined ? null : v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "object" ? "object" : typeof v === "string" ? "string" : typeof v === "number" ? "number" : "boolean");
/** p::text sebagai ukuran kasar (octet_length) */
const ukuran = (p: unknown) => Buffer.byteLength(JSON.stringify(p) ?? "");
const RE_UUID = /^[0-9a-f-]{36}$/;
const RE_RP = /^[0-9]{1,9}$/;

/** atur_resep_menu(p) → menu_internal.atur_resep */
export async function aturResepMenu(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "hrd", "finance"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Admin Gudang/HRD/Finance yang dapat mengatur resep");
  if (ukuran(p) > 100000) throw new GalatRpc("Data terlalu besar");
  const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [uuidPg(ambil(p, "menu_id"))]);
  if (!m) throw new GalatRpc("Menu tidak ditemukan");
  if (Number(m.titipan)) throw new GalatRpc("Produk titipan memakai harga titip, bukan resep");
  const bahan = ambil(p, "bahan");
  if (!Array.isArray(bahan) || bahan.length > 100) throw new GalatRpc("Isi 0-100 bahan");
  for (const z of bahan) {
    const t = teks(ambil(z, "takaran")) ?? "";
    if (!objek(z) || !RE_UUID.test(teks(z.bahan_id) ?? "") || !/^[0-9]{1,7}(\.[0-9]{1,3})?$/.test(t) || Number(t) <= 0 || Number(t) > 1e6)
      throw new GalatRpc("Takaran wajib angka lebih dari 0 (maks. 3 desimal dalam satuan pakai)");
  }
  for (const z of bahan as Json[]) {
    if (!("satuan" in z) || z.satuan === null) continue;
    if (typeof z.satuan !== "string" || panjang(trimPg(z.satuan)!) < 1 || panjang(trimPg(z.satuan)!) > 20) throw new GalatRpc("Satuan tampilan maksimal 20 huruf");
  }
  const ids = (bahan as Json[]).map((z) => teks(z.bahan_id)!);
  if (new Set(ids).size !== ids.length) throw new GalatRpc("Bahan tidak boleh berulang");
  for (const b of ids) if (!(await satu(k, "SELECT 1 FROM bahan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [uuidPg(b)]))) throw new GalatRpc("Bahan tidak ditemukan");
  const lama = await q(k, "SELECT bahan_id, takaran, satuan_tampil FROM resep WHERE menu_id = ? AND varian_id IS NULL AND mode = 'asli' AND deleted_at IS NULL", [m.id]);
  await ubah(k, "resep", "menu_id = ? AND varian_id IS NULL AND mode = 'asli' AND deleted_at IS NULL", [m.id], { deleted_at: kini() });
  let n = 0;
  for (const z of bahan as Json[]) {
    const sat = trimPg(teks(z.satuan) ?? "");
    await sisip(k, "resep", { mode: "asli", menu_id: m.id, varian_id: null, bahan_id: uuidPg(z.bahan_id), takaran: teks(z.takaran), satuan_tampil: sat === "" ? null : sat });
    n++;
  }
  await catatLog(k, "resep_menu", "menu", String(m.id), lama.map((r) => ({ bahan_id: r.bahan_id, takaran: Number(r.takaran), satuan: r.satuan_tampil })), bahan);
  return n;
}

/** atur_varian_menu(p) → menu_internal.atur_varian */
export async function aturVarianMenu(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "hrd"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Admin Gudang/HRD yang dapat mengatur varian menu");
  if (ukuran(p) > 200000) throw new GalatRpc("Data terlalu besar");
  const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [uuidPg(ambil(p, "menu_id"))]);
  if (!m || m.induk_id != null) throw new GalatRpc("Menu induk tidak ditemukan");
  const kem = ambil(p, "kemasan"), ops = ambil(p, "opsi");
  if (!Array.isArray(kem) || !Array.isArray(ops)) throw new GalatRpc("Format varian tidak valid");
  if (kem.length > 12 || ops.length > 60) throw new GalatRpc("Pilihan terlalu banyak");
  const nm = (z: unknown) => trimPg(teks(ambil(z, "nama")) ?? "")!;
  for (const z of kem) {
    const id = teks(ambil(z, "id"));
    if (!objek(z) || panjang(nm(z)) < 1 || panjang(nm(z)) > 40 || !RE_RP.test(teks(z.harga_langsung) ?? "") || !RE_RP.test(teks(z.harga_ojol) ?? "") || (id != null && id !== "" && !RE_UUID.test(id)))
      throw new GalatRpc("Nama kemasan 1-40 karakter dan harga berupa rupiah bulat 0 atau lebih");
  }
  if (new Set(kem.map((z) => nm(z).toLowerCase())).size !== kem.length) throw new GalatRpc("Nama kemasan tidak boleh sama");
  for (const z of ops) {
    if (!objek(z) || !["Gula", "Suhu", "Ukuran", "Extra"].includes(teks(z.grup) ?? "") || panjang(nm(z)) < 1 || panjang(nm(z)) > 40 || !RE_RP.test(teks(z.tambahan_harga) ?? "0"))
      throw new GalatRpc("Pilihan wajib punya grup, nama 1-40 karakter, dan harga tambahan rupiah 0 atau lebih");
  }
  if (new Set(ops.map((z) => `${teks(ambil(z, "grup"))}\u0000${nm(z).toLowerCase()}`)).size !== ops.length) throw new GalatRpc("Pilihan dalam satu grup tidak boleh sama");
  const anakLama = await q(k, "SELECT id, kemasan, harga_langsung, harga_ojol, aktif FROM menu WHERE induk_id = ? AND deleted_at IS NULL", [m.id]);
  const lama = { kemasan: anakLama.map((r) => ({ id: r.id, kemasan: r.kemasan, langsung: Number(r.harga_langsung), ojol: Number(r.harga_ojol), aktif: r.aktif == null ? null : Boolean(Number(r.aktif)) })) };
  const ids: string[] = [], baru: string[] = [];
  for (const x of kem as Json[]) {
    const cid = teks(x.id) === "" ? null : uuidPg(x.id);
    const n = nm(x);
    const aktif = boolPg(x.aktif) ?? true;
    if (cid != null) {
      const r = await ubah(k, "menu", "id = ? AND induk_id = ? AND deleted_at IS NULL", [cid, m.id],
        { kemasan: n, nama: `${m.nama} (${n})`, harga_langsung: bigintPg(x.harga_langsung), harga_ojol: bigintPg(x.harga_ojol), aktif, kategori_id: m.kategori_id, foto_url: m.foto_url });
      if (!r.length) throw new GalatRpc("Kemasan sudah berubah. Muat ulang halaman dahulu");
      ids.push(cid);
    } else {
      const r = await sisip(k, "menu", { mode: "asli", kategori_id: m.kategori_id, nama: `${m.nama} (${n})`, harga_langsung: bigintPg(x.harga_langsung), harga_ojol: bigintPg(x.harga_ojol),
        aktif, foto_url: m.foto_url, urutan: m.urutan, induk_id: m.id, kemasan: n });
      baru.push(String(r.id)); ids.push(String(r.id));
    }
  }
  await ubah(k, "menu", `induk_id = ? AND deleted_at IS NULL ${ids.length ? "AND id NOT IN (?)" : ""}`, ids.length ? [m.id, ids] : [m.id], { deleted_at: kini(), aktif: false });
  await ubah(k, "varian", "deleted_at IS NULL AND menu_id IN (SELECT id FROM menu WHERE induk_id = ? AND deleted_at IS NOT NULL)", [m.id], { deleted_at: kini() });
  const anak = [String(m.id), ...(await q(k, "SELECT id FROM menu WHERE induk_id = ? AND deleted_at IS NULL", [m.id])).map((r) => String(r.id))];
  for (const an of anak) {
    const vs = await q(k, "SELECT id, grup, nama FROM varian WHERE menu_id = ? AND deleted_at IS NULL", [an]);
    const hapusIds = vs.filter((v) => !(ops as Json[]).some((z) => teks(z.grup) === v.grup && nm(z).toLowerCase() === String(v.nama ?? "").toLowerCase())).map((v) => v.id);
    if (hapusIds.length) await ubah(k, "varian", "id IN (?)", [hapusIds], { deleted_at: kini() });
    for (const x of ops as Json[]) {
      const n = nm(x), th = bigintPg(x.tambahan_harga) ?? 0;
      const r = await ubah(k, "varian", "menu_id = ? AND deleted_at IS NULL AND CAST(grup AS BINARY) = CAST(? AS BINARY) AND CAST(LOWER(nama) AS BINARY) = CAST(LOWER(?) AS BINARY)", [an, teks(x.grup), n], { nama: n, tambahan_harga: th });
      if (!r.length) await sisip(k, "varian", { mode: "asli", menu_id: an, grup: teks(x.grup), nama: n, tambahan_harga: th });
    }
  }
  if (baru.length) {
    const rs = await q(k, `SELECT b.id menu_id, va.id varian_id, r.bahan_id, CAST(r.takaran AS CHAR) takaran FROM menu b
      JOIN resep r ON r.menu_id = ? AND r.mode = 'asli' AND r.deleted_at IS NULL
      LEFT JOIN varian vi ON vi.id = r.varian_id
      LEFT JOIN varian va ON va.menu_id = b.id AND va.deleted_at IS NULL AND CAST(va.grup AS BINARY) = CAST(vi.grup AS BINARY) AND CAST(LOWER(va.nama) AS BINARY) = CAST(LOWER(vi.nama) AS BINARY)
      WHERE b.id IN (?) AND (r.varian_id IS NULL OR va.id IS NOT NULL)`, [m.id, baru]);
    for (const r of rs) await sisip(k, "resep", { mode: "asli", menu_id: r.menu_id, varian_id: r.varian_id, bahan_id: r.bahan_id, takaran: r.takaran });
  }
  await catatLog(k, "varian_menu", "menu", String(m.id), lama, p);
  return { kemasan: ids, baru };
}

/** atur_rumus_hpp(p_rumus, p_grup) */
export async function aturRumusHpp(k: Konteks, a: { p_rumus: unknown; p_grup: unknown }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Owner/Akunting");
  const r = a.p_rumus;
  const lbl = trimPg(teks(ambil(r, "label_titipan")));
  const label = lbl == null ? null : [...lbl].slice(0, 60).join("");
  const rumus = { kiriman_gudang: boolPg(ambil(r, "kiriman_gudang")) ?? true, titipan: boolPg(ambil(r, "titipan")) ?? true, label_titipan: label == null || label === "" ? "Tagihan snack & cheesecake" : label };
  await k.c.query("UPDATE perusahaan SET rumus_hpp = ? WHERE id IS NOT NULL", [JSON.stringify(rumus)]);
  await catatOutlet(k, null, ["perusahaan"]);
  const g = a.p_grup ?? {};
  if (!objek(g)) throw new GalatRpc("cannot call jsonb_each_text on a non-object");
  for (const [kk, v] of Object.entries(g)) {
    const gv = teks(v);
    if (gv === "hpp" || gv === "beban" || gv === "lain") await ubah(k, "kategori_biaya", "id = ?", [uuidPg(kk)], { grup: gv });
  }
  await catatLog(k, "atur_rumus_hpp", "perusahaan", null, null, { rumus: a.p_rumus ?? null, grup: a.p_grup ?? null });
  return null;
}

/** tambah_hpp(p) */
export async function tambahHpp(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]))) throw new GalatRpc("Tidak diizinkan");
  const seri = teks(ambil(p, "seri")) ?? "Ice";
  if (!["Ice", "Hot", "Can"].includes(seri)) throw new GalatRpc("Seri tidak valid");
  const bahan = ambil(p, "bahan");
  if (jsonTipe(bahan) !== "array" || (bahan as unknown[]).length < 1 || (bahan as unknown[]).length > 100) throw new GalatRpc("Isi 1–100 bahan");
  let mid = teks(ambil(p, "menu_id")) === "" ? null : uuidPg(ambil(p, "menu_id"));
  if (mid == null) {
    const nama = trimPg(teks(ambil(p, "nama")) ?? "")!;
    if (panjang(nama) < 1 || panjang(nama) > 100 || (bigintPg(ambil(p, "harga")) ?? 0) <= 0 || (bigintPg(ambil(p, "harga_ojol")) ?? 0) <= 0) throw new GalatRpc("Nama dan harga menu wajib diisi");
    const kat = teks(ambil(p, "kategori_id"));
    const r = await sisip(k, "menu", { mode: "asli", nama: trimPg(teks(ambil(p, "nama"))), kategori_id: kat === "" ? null : uuidPg(kat), harga_langsung: bigintPg(ambil(p, "harga")), harga_ojol: bigintPg(ambil(p, "harga_ojol")), aktif: true });
    mid = String(r.id);
  }
  if (!(await satu(k, "SELECT id FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL AND NOT COALESCE(titipan, FALSE) FOR UPDATE", [mid]))) throw new GalatRpc("Pilih menu aktif non-titipan");
  if (await satu(k, "SELECT 1 FROM hpp_menu WHERE menu_id = ? AND seri = ? AND deleted_at IS NULL", [mid, seri])) throw new GalatRpc("HPP seri ini sudah ada");
  if (await satu(k, "SELECT 1 FROM resep WHERE menu_id = ? AND deleted_at IS NULL", [mid])) throw new GalatRpc("Menu sudah punya resep. Gunakan menu POS baru untuk resep berbeda");
  const kunciB = (bahan as unknown[]).map((z) => teks(ambil(z, "id")));
  if (new Set(kunciB).size !== kunciB.length) throw new GalatRpc("Bahan tidak boleh berulang");
  const komponen: Json[] = []; const takaranAll: string[] = []; const harga: string[] = [];
  for (const x of bahan as unknown[]) {
    const b = await satu(k, "SELECT * FROM bahan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL LOCK IN SHARE MODE", [uuidPg(ambil(x, "id"))]);
    if (!b) throw new GalatRpc("Bahan tidak ditemukan");
    const tt = teks(ambil(x, "qty")); const t = numericPg(tt);
    if (t == null || t <= 0 || t > 1e6) throw new GalatRpc("Takaran tidak valid");
    const hp = b.harga_pokok == null ? "0" : String(b.harga_pokok);
    const biaya = (await satu(k, "SELECT CAST(ROUND(CAST(? AS DECIMAL(38,10)) * CAST(? AS DECIMAL(38,10)), 4) AS CHAR) v", [tt!.trim(), hp]))!.v;
    komponen.push({ nama: b.nama, qty: t, satuan: b.satuan_pakai, harga_unit: Number(hp), biaya: Number(biaya) });
    takaranAll.push(tt!.trim()); harga.push(hp);
    await sisip(k, "resep", { mode: "asli", menu_id: mid, bahan_id: b.id, takaran: tt!.trim() });
  }
  const total = takaranAll.length ? (await satu(k, `SELECT CAST(ROUND(${takaranAll.map(() => "CAST(? AS DECIMAL(38,10)) * CAST(? AS DECIMAL(38,10))").join(" + ")}, 4) AS CHAR) v`, takaranAll.flatMap((t, i) => [t, harga[i]])))!.v : "0";
  const nama = (await satu(k, "SELECT nama FROM menu WHERE id = ?", [mid]))?.nama ?? null;
  const h = await sisip(k, "hpp_menu", { menu_id: mid, nama_hpp: nama, seri, komponen: JSON.stringify(komponen), total_hpp: total });
  return h.id;
}
