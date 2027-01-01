// M3b: port simpan_opname_terukur, terima_belanja_bahan (operasional_outlet_internal), salin_katalog_outlet (usaha_internal.salin).
import { catatOutlet } from "../siaran";
import { createHash, randomUUID } from "node:crypto";
import { GalatRpc, hariIniWib, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, kunci, menuBoleh, peranDiOutlet } from "./umum";
import { numericPg, tanggalPg, teks, uuidPg } from "./cast-pg";
import { sisip, ubah } from "./tulis";
import { geserStok } from "./pos-checkout";
import { gudangPusat } from "./stok-outlet";

type Json = Record<string, unknown>;
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const ambil = (v: unknown, kk: string) => (objek(v) ? v[kk] : undefined);
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const kiri = (s: string, n: number) => [...s].slice(0, n).join("");
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const D = "CAST(? AS DECIMAL(38,10))";
const desimal = async (k: Konteks, ekspr: string, p: unknown[]) => String((await satu(k, `SELECT CAST(${ekspr} AS CHAR) v`, p))!.v);
function lebih3Desimal(s: string) {
  const t = s.trim().toLowerCase();
  if (t.includes("e")) { const n = Number(t); return Math.round(n * 1000) / 1000 !== n; }
  return /[1-9]/.test((t.split(".")[1] ?? "").slice(3));
}
/** INSERT stok(…, 0) ON CONFLICT DO NOTHING + trigger log_stok */
async function pastikanStok(k: Konteks, o: string, b: string) {
  if (await satu(k, "SELECT 1 FROM stok WHERE mode = 'asli' AND outlet_id = ? AND bahan_id = ?", [o, b])) return;
  const id = randomUUID();
  await k.c.query("INSERT INTO stok (id, mode, outlet_id, bahan_id, jumlah) VALUES (?, 'asli', ?, ?, 0)", [id, o, b]);
  await catatOutlet(k, o, ["stok"]);
  await catatLog(k, "create", "stok", id, null, keJsonPg("stok", (await satu(k, "SELECT * FROM stok WHERE id = ?", [id]))!));
}

/** simpan_opname_terukur(p) */
export async function simpanOpnameTerukur(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  const o = uuidPg(ambil(p, "outlet_id")), req = uuidPg(ambil(p, "request_id")), d = tanggalPg(ambil(p, "tanggal"));
  if (k.uid == null || !((await gudangPusat(k)) || (await punyaPeran(k, ["hrd", "finance"])) || (o != null && (await peranDiOutlet(k, o, ["kasir", "barista", "spv"])))))
    throw new GalatRpc("Tidak berwenang melakukan SO outlet ini");
  const pTeks = jsonbTeks(p);
  if (Buffer.byteLength(pTeks) > 500000) throw new GalatRpc("Data terlalu besar");
  if (req == null) throw new GalatRpc("Identitas penyimpanan diperlukan");
  await kunci(k, `opname-req:${req}`);
  const ada = await satu(k, "SELECT id, request_hash FROM opname WHERE request_id = ? AND outlet_id = ? AND dibuat_oleh = ?", [req, o, k.uid]);
  if (ada) {
    if (ada.request_hash !== md5(pTeks)) throw new GalatRpc("Permintaan SO sudah tersimpan dengan isi berbeda. Muat ulang riwayat dahulu.");
    return ada.id;
  }
  if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND deleted_at IS NULL AND mode = 'asli'", [o]))) throw new GalatRpc("Outlet tidak tersedia");
  if (d == null || d > hariIniWib()) throw new GalatRpc("Tanggal SO tidak valid atau belum terjadi");
  const items = ambil(p, "items");
  if (!Array.isArray(items) || items.length === 0) throw new GalatRpc("Isi hasil hitung fisik");
  const kb = items.map((z) => teks(ambil(z, "bahan_id")));
  if (new Set(kb).size !== kb.length) throw new GalatRpc("Bahan SO berulang");
  // ORDER BY value->>'bahan_id' (teks, NULL terakhir)
  const urut = [...items].sort((x, y) => { const a1 = teks(ambil(x, "bahan_id")), b1 = teks(ambil(y, "bahan_id")); return a1 == null ? 1 : b1 == null ? -1 : a1 < b1 ? -1 : a1 > b1 ? 1 : 0; });
  for (const x of urut) {
    const b = await satu(k, "SELECT * FROM bahan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [uuidPg(ambil(x, "bahan_id"))]);
    const ft = teks(ambil(x, "qty_fisik")); const f = numericPg(ft);
    if (!b || f == null || f < 0 || f > 99999999999.999 || lebih3Desimal(ft!)) throw new GalatRpc("Bahan/jumlah SO tidak valid");
    await pastikanStok(k, o!, String(b.id));
    const sist = (await satu(k, "SELECT jumlah FROM stok WHERE mode = 'asli' AND outlet_id = ? AND bahan_id = ? FOR UPDATE", [o, b.id]))!.jumlah;
    const qs = numericPg(ambil(x, "qty_sistem"));
    if (qs == null || Math.abs(Number(sist) - qs) > 0.0001) throw new GalatRpc("Stok berubah selama penghitungan. Muat ulang lalu periksa hasil SO sebelum menyimpan.");
  }
  const nama = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
  const cat = teks(ambil(p, "catatan"));
  const op = await sisip(k, "opname", { outlet_id: o, tanggal: d, catatan: cat == null ? null : kiri(cat, 300), request_id: req, request_hash: md5(pTeks), created_at: kini(), petugas_nama: nama });
  for (const x of urut) {
    const b = (await satu(k, "SELECT * FROM bahan WHERE id = ?", [uuidPg(ambil(x, "bahan_id"))]))!;
    const ft = teks(ambil(x, "qty_fisik"))!.trim();
    const sist = String((await satu(k, "SELECT jumlah FROM stok WHERE mode = 'asli' AND outlet_id = ? AND bahan_id = ?", [o, b.id]))!.jumlah);
    const hu = await satu(k, `SELECT CAST(COALESCE(COALESCE(NULLIF(b.harga_jual_gudang, 0), b.harga_beli, 0) / NULLIF(b.konversi, 0), 0) AS CHAR) hu,
        ROUND(${D} * COALESCE(COALESCE(NULLIF(b.harga_jual_gudang, 0), b.harga_beli, 0) / NULLIF(b.konversi, 0), 0)) nilai
      FROM (SELECT CAST(harga_jual_gudang AS DECIMAL(65,30)) harga_jual_gudang, CAST(harga_beli AS DECIMAL(65,30)) harga_beli, konversi FROM bahan WHERE id = ?) b`, [ft, b.id]);
    await k.c.query("INSERT INTO item_opname (id, opname_id, bahan_id, qty_sistem, qty_fisik, harga_unit, nilai) VALUES (UUID(), ?, ?, ?, ?, ?, ?)", [op.id, b.id, sist, ft, hu!.hu, hu!.nilai]);
    if (Number(ft) !== Number(sist)) await geserStok(k, "asli", o!, String(b.id), await desimal(k, `${D} - ${D}`, [ft, sist]), "opname", String(op.id), `SO outlet ${d}`);
  }
  const tot = (await satu(k, `SELECT COALESCE(ROUND(SUM(GREATEST(s.jumlah, 0) * COALESCE(NULLIF(CAST(bb.harga_jual_gudang AS DECIMAL(65,30)), 0), bb.harga_beli, 0) / NULLIF(bb.konversi, 0))), 0) t
    FROM stok s JOIN bahan bb ON bb.id = s.bahan_id WHERE s.mode = 'asli' AND s.outlet_id = ? AND bb.mode = 'asli' AND bb.deleted_at IS NULL`, [o]))!.t;
  await k.c.query("UPDATE opname SET total_nilai = ? WHERE id = ?", [String(tot), op.id]);
  return op.id;
}

/** terima_belanja_bahan(p) */
export async function terimaBelanjaBahan(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  const r = await satu(k, "SELECT * FROM belanja_bahan_outlet WHERE id = ? FOR UPDATE", [uuidPg(ambil(p, "id"))]);
  if (k.uid == null || !r || !((await punyaPeran(k, ["owner", "admin_pusat"])) || (await peranDiOutlet(k, String(r.outlet_id), ["kasir", "barista", "spv"]))))
    throw new GalatRpc("Penerimaan hanya oleh petugas outlet terkait");
  const pItems = ambil(p, "items");
  const ct = teks(ambil(p, "catatan"));
  const catatan = ct == null ? null : kiri(trimPg(ct), 500);
  if (r.diterima_at != null) {
    const sama = pItems === undefined ? r.hasil == null : r.hasil != null && Number((await satu(k, "SELECT CAST(? AS JSON) = CAST(? AS JSON) s", [typeof r.hasil === "string" ? r.hasil : JSON.stringify(r.hasil), JSON.stringify(pItems)]))!.s) === 1;
    if (!sama || (r.catatan ?? "") !== (catatan ?? "")) throw new GalatRpc("Penerimaan sudah dikonfirmasi dengan hasil berbeda");
    return null;
  }
  if (!(await satu(k, "SELECT 1 FROM biaya_outlet WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [r.biaya_id]))) throw new GalatRpc("Pengeluaran sudah dihapus");
  const rItems = (typeof r.items === "string" ? JSON.parse(r.items) : r.items) as unknown;
  const rArr = Array.isArray(rItems) ? rItems : null;
  if (rArr == null) throw new GalatRpc(objek(rItems) ? "cannot get array length of a non-array" : "cannot get array length of a scalar");
  if (!Array.isArray(pItems) || pItems.length !== rArr.length || new Set(pItems.map((z) => teks(ambil(z, "bahan_id")))).size !== pItems.length) throw new GalatRpc("Periksa seluruh bahan tanpa duplikasi");
  const urut = [...rArr].sort((x, y) => { const a1 = teks(ambil(x, "bahan_id")), b1 = teks(ambil(y, "bahan_id")); return a1 == null ? 1 : b1 == null ? -1 : a1 < b1 ? -1 : a1 > b1 ? 1 : 0; });
  for (const x of urut) {
    const bid = teks(ambil(x, "bahan_id"));
    const y = pItems.find((z) => teks(ambil(z, "bahan_id")) === bid && bid != null);
    const qt = teks(ambil(y, "qty")); const qn = numericPg(qt); const beli = numericPg(ambil(x, "qty"));
    if (qn == null || qn < 0 || (beli != null && qn > beli) || beli == null || lebih3Desimal(qt!)) throw new GalatRpc("Jumlah diterima harus 0 sampai jumlah dibeli");
    if (qn !== beli && [...trimPg(ct ?? "")].length < 3) throw new GalatRpc("Catat alasan barang kurang/rusak/tidak sesuai");
    if (qn > 0) await geserStok(k, "asli", String(r.outlet_id), uuidPg(bid)!, await desimal(k, D, [qt!.trim()]), "pembelian", String(r.id), "Penerimaan pembelian langsung");
  }
  const nama = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
  await k.c.query("UPDATE belanja_bahan_outlet SET hasil = ?, diterima_at = ?, diterima_oleh = ?, nama_penerima = ?, catatan = ? WHERE id = ?",
    [pItems === undefined ? null : JSON.stringify(pItems), kini(), k.uid, nama, catatan, r.id]);
  await catatOutlet(k, String(r.outlet_id), ["belanja_bahan_outlet"]);
  return null;
}

/** salin_katalog_outlet(p) */
export async function salinKatalogOutlet(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  const o = uuidPg(ambil(p, "outlet_id"));
  const asal = teks(ambil(p, "asal")) === "" ? null : uuidPg(ambil(p, "asal"));
  const req = uuidPg(ambil(p, "request_id"));
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Hanya Admin Pusat/Owner");
  if (req == null) throw new GalatRpc("Identitas permintaan wajib");
  await kunci(k, `usaha-request:${req}`);
  const prev = await satu(k, "SELECT pengguna_id, hasil, payload = CAST(? AS JSON) sama FROM usaha_internal__perintah WHERE id = ?", [JSON.stringify(p), req]);
  if (prev) {
    if (prev.pengguna_id !== k.uid || !Number(prev.sama)) throw new GalatRpc("ID permintaan sudah dipakai");
    return typeof prev.hasil === "string" ? JSON.parse(prev.hasil) : prev.hasil;
  }
  const ot = await satu(k, "SELECT * FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [o]);
  if (!ot || asal === o) throw new GalatRpc("Outlet tujuan/sumber tidak valid");
  if ((await satu(k, "SELECT 1 FROM menu WHERE outlet_id = ?", [o])) || (await satu(k, "SELECT 1 FROM transaksi WHERE outlet_id = ? LIMIT 1", [o])))
    throw new GalatRpc("Mulai kosong/salin hanya untuk outlet tanpa menu khusus dan tanpa riwayat penjualan");
  if (asal != null && !(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [asal]))) throw new GalatRpc("Outlet sumber tidak ditemukan");
  let n = 0;
  if (asal != null) {
    await kunci(k, `salin-katalog:${asal}`);
    const semua = await q(k, "SELECT * FROM menu WHERE mode = 'asli' AND deleted_at IS NULL ORDER BY (induk_id IS NOT NULL), id");
    const src: Json[] = [];
    for (const m of semua) if (await menuBoleh(k, asal, String(m.id))) src.push(m);
    const boleh = new Set(src.map((m) => String(m.id)));
    for (const m of src) {
      if (m.induk_id == null) continue;
      const parent = semua.find((x) => x.id === m.induk_id);
      if (!parent || parent.induk_id != null || !boleh.has(String(parent.id))) throw new GalatRpc("Struktur kemasan sumber perlu diperbaiki terlebih dahulu");
    }
    const mm = new Map<string, string>(), vm = new Map<string, string>();
    for (const m of src) {
      const baru = randomUUID(); mm.set(String(m.id), baru);
      await sisip(k, "menu", { id: baru, mode: m.mode, nama: m.nama, kategori_id: m.kategori_id, harga_langsung: m.harga_langsung, harga_ojol: m.harga_ojol, aktif: m.aktif, foto_url: m.foto_url,
        urutan: m.urutan, titipan: m.titipan, produsen: m.produsen, harga_titip: m.harga_titip, produsen_id: m.produsen_id, induk_id: m.induk_id == null ? null : mm.get(String(m.induk_id)) ?? null,
        kemasan: m.kemasan, outlet_id: o, penyajian: m.penyajian, jenis_kemasan: m.jenis_kemasan });
      n++;
    }
    const ids = [...mm.keys()];
    if (ids.length) {
      for (const v of await q(k, "SELECT * FROM varian WHERE mode = 'asli' AND deleted_at IS NULL AND menu_id IN (?)", [ids])) {
        const baru = randomUUID(); vm.set(String(v.id), baru);
        await sisip(k, "varian", { id: baru, mode: v.mode, menu_id: mm.get(String(v.menu_id)), grup: v.grup, nama: v.nama, tambahan_harga: v.tambahan_harga });
      }
      for (const r of await q(k, "SELECT mode, menu_id, varian_id, bahan_id, CAST(takaran AS CHAR) takaran FROM resep WHERE mode = 'asli' AND deleted_at IS NULL AND menu_id IN (?)", [ids])) {
        if (r.varian_id != null && !vm.has(String(r.varian_id))) throw new GalatRpc("Resep sumber menunjuk varian yang sudah dihapus");
        await sisip(k, "resep", { mode: r.mode, menu_id: mm.get(String(r.menu_id)), varian_id: r.varian_id == null ? null : vm.get(String(r.varian_id)), bahan_id: r.bahan_id, takaran: r.takaran });
      }
      for (const h of await q(k, "SELECT menu_id, nama_hpp, seri, komponen, CAST(total_hpp AS CHAR) total_hpp, harga_jual FROM hpp_menu WHERE deleted_at IS NULL AND menu_id IN (?)", [ids]))
        await sisip(k, "hpp_menu", { menu_id: mm.get(String(h.menu_id)), nama_hpp: h.nama_hpp, seri: h.seri, komponen: typeof h.komponen === "string" ? h.komponen : JSON.stringify(h.komponen), total_hpp: h.total_hpp, harga_jual: h.harga_jual });
      for (const t of await q(k, "SELECT menu_id, barang_id, CAST(qty AS CHAR) qty FROM isi_titipan WHERE menu_id IN (?)", [ids]))
        { await k.c.query("INSERT INTO isi_titipan (menu_id, barang_id, qty) VALUES (?, ?, ?)", [mm.get(String(t.menu_id)), t.barang_id, t.qty]); await catatOutlet(k, null, ["isi_titipan"]); }
    }
  }
  await ubah(k, "outlet", "id = ?", [o], { katalog_bersama: false });
  await catatLog(k, "siapkan_katalog_outlet", "outlet", o, null, { sumber: asal, jumlah_menu: n });
  const hasil = { jumlah_menu: n };
  await k.c.query("INSERT INTO usaha_internal__perintah (id, pengguna_id, payload, hasil) VALUES (?, ?, ?, ?)", [req, k.uid, JSON.stringify(p), JSON.stringify(hasil)]);
  return hasil;
}
