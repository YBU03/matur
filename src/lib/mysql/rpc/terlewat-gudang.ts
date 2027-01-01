// Port RPC gudang yang terlewat: kirim/terima/batal/periksa kiriman, selisih, harga jual, pemeriksa, penyesuaian invoice,
// telepon dokumen, profil outlet dokumen, biaya gudang. Aritmetika numeric dikerjakan di SQL (DECIMAL) agar presisi setara PG.
import { GalatRpc, q, satu, sekarangMysql, type Konteks } from "./dasar";
import { catatLog, keJsonPg, kunci, peranDiOutlet } from "./umum";
import { gudangPusat } from "./stok-outlet";
import { basisDokumen, bolehGudang } from "./gudang";
import { geserStok } from "./pos-checkout";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const D = "DECIMAL(65,20)";
const trim = (v: unknown) => (v == null ? "" : String(v)).replace(/^\s+|\s+$/g, "");
const potong = (v: unknown, n: number) => (v == null ? null : [...String(v)].slice(0, n).join(""));
const uuid = (v: unknown) => { if (v == null || v === "") return null; const s = String(v); if (!/^[0-9a-f-]{36}$/i.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`); return s.toLowerCase(); };
const angka = (v: unknown) => { if (v == null) return null; const s = String(v).trim(); if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) throw new GalatRpc(`invalid input syntax for type numeric: "${String(v)}"`); return s; };
/** Evaluasi ekspresi DECIMAL di MySQL; hasil teks tanpa nol ekor. */
async function hitung(k: Konteks, ekspr: string, p: unknown[]) {
  const v = String((await satu(k, `SELECT CAST(${ekspr} AS ${D}) v`, p))!.v);
  return v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v;
}
async function benar(k: Konteks, ekspr: string, p: unknown[]) { return Boolean(Number((await satu(k, `SELECT (${ekspr}) v`, p))!.v)); }
const totalDiterima = `(SELECT COALESCE(SUM(ROUND(COALESCE(qty_diterima, 0) * harga)), 0) FROM item_kiriman WHERE kiriman_id = ?)`;
const JT = `JSON_TABLE(r.items, '$[*]' COLUMNS(id VARCHAR(64) PATH '$.id', baik ${D} PATH '$.baik', rusak ${D} PATH '$.rusak', salah ${D} PATH '$.salah')) j`;

/** gudang_internal.kirim_asli(p_id) */
async function kirimAsli(k: Konteks, id: string) {
  if (!(await gudangPusat(k))) throw new GalatRpc("Hanya Admin Gudang / Pusat");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? FOR UPDATE", [id]);
  if (!kr || kr.status !== "draft") throw new GalatRpc("Kiriman tidak ditemukan atau sudah dikirim");
  const items = await q(k, "SELECT * FROM item_kiriman WHERE kiriman_id = ?", [id]);
  if (!items.length) throw new GalatRpc("Tambahkan barang dulu");
  for (const i of items) await geserStok(k, kr.mode as string, null, i.bahan_id as string, await hitung(k, `-(CAST(? AS ${D}) * CAST(? AS ${D}))`, [i.qty, i.konversi]), "kiriman_keluar", id, kr.nomor as string);
  const total = (await satu(k, "SELECT COALESCE(SUM(ROUND(qty * harga)), 0) t FROM item_kiriman WHERE kiriman_id = ?", [id]))!.t;
  await ubah(k, "kiriman", "id = ?", [id], { status: "dikirim", dikirim_at: sekarangMysql(new Date()), total: Number(total) });
}

/** kirim_kiriman(p_id) → gudang_internal.kirim */
export async function kirimKiriman(k: Konteks, a: { p_id: string }) {
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Tidak berwenang mengirim");
  await kunci(k, "gudang-stok:asli");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!kr || kr.status !== "draft") throw new GalatRpc("Kiriman bukan draft");
  for (const i of await q(k, "SELECT * FROM item_kiriman WHERE kiriman_id = ? ORDER BY bahan_id FOR UPDATE", [a.p_id])) {
    const h = (await satu(k, "SELECT NULLIF(harga_pokok, 0) h FROM bahan WHERE id = ? AND deleted_at IS NULL LOCK IN SHARE MODE", [i.bahan_id]))?.h ?? null;
    if (await benar(k, `(SELECT COALESCE(SUM(jumlah), 0) FROM stok WHERE mode = 'asli' AND outlet_id IS NULL AND bahan_id = ?) < (SELECT SUM(qty * konversi) FROM item_kiriman WHERE kiriman_id = ? AND bahan_id = ?)`, [i.bahan_id, a.p_id, i.bahan_id]))
      throw new GalatRpc(`Stok gudang tidak cukup untuk ${i.nama}`);
    const hpp = h == null ? null : await hitung(k, `CAST(? AS ${D}) * CAST(? AS ${D})`, [h, i.konversi]);
    await k.c.query("INSERT INTO gudang_internal__hpp_kiriman (item_id, hpp) VALUES (?, ?) ON DUPLICATE KEY UPDATE hpp = VALUES(hpp)", [i.id, hpp]);
  }
  const kep = (await satu(k, "SELECT kepemilikan FROM outlet WHERE id = ?", [kr.outlet_id]))?.kepemilikan ?? null;
  await ubah(k, "kiriman", "id = ?", [a.p_id], { kepemilikan_snapshot: kep });
  await kirimAsli(k, a.p_id);
  return null;
}

/** periksa_kiriman(p_id, p_client, p_items, p_catatan, p_foto) */
export async function periksaKiriman(k: Konteks, a: { p_id: string; p_client: string | null; p_items: unknown; p_catatan: string | null; p_foto: string | null }) {
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!kr || !((await gudangPusat(k)) || (await peranDiOutlet(k, kr.outlet_id as string, ["kasir", "barista", "spv"])))) throw new GalatRpc("Tidak diizinkan menerima kiriman");
  const ada = await satu(k, "SELECT id FROM penerimaan_kiriman WHERE client_id = ? AND kiriman_id = ? AND penerima_id = ?", [a.p_client, a.p_id, k.uid]);
  if (ada) return ada.id as string;
  if (kr.status !== "dikirim") throw new GalatRpc("Kiriman sudah selesai atau belum dikirim");
  const items = a.p_items as Json[];
  const nItem = Number((await satu(k, "SELECT COUNT(*) n FROM item_kiriman WHERE kiriman_id = ?", [a.p_id]))!.n);
  if (!Array.isArray(items) || items.length !== nItem) throw new GalatRpc("Periksa seluruh barang");
  const idTeks = items.map((x) => (x?.id == null ? null : String(x.id)));
  if (new Set(idTeks).size !== idTeks.length) throw new GalatRpc("Item berulang");
  for (const x of idTeks) if (!(await satu(k, "SELECT 1 FROM item_kiriman WHERE id = ? AND kiriman_id = ?", [uuid(x), a.p_id]))) throw new GalatRpc("Item bukan milik kiriman");
  const foto = a.p_foto === "" ? null : a.p_foto;
  if (foto != null && !(foto.startsWith(`kiriman/${kr.outlet_id}/${k.uid}/`) && (await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = 'operasional-bukti' AND BINARY name = ?", [foto])))) throw new GalatRpc("Bukti foto tidak valid");
  for (const i of await q(k, "SELECT * FROM item_kiriman WHERE kiriman_id = ? ORDER BY id FOR UPDATE", [a.p_id])) {
    const x = items.find((z) => String(z.id) === i.id) ?? {};
    const baik = angka(x.baik), rusak = angka(x.rusak), salah = angka(x.salah);
    if (baik == null || rusak == null || salah == null || (await benar(k, `LEAST(CAST(? AS ${D}), CAST(? AS ${D}), CAST(? AS ${D})) < 0`, [baik, rusak, salah]))) throw new GalatRpc("Jumlah pemeriksaan tidak valid");
    const lama = await hitung(k, `(SELECT COALESCE(SUM(j.baik + j.rusak + j.salah), 0) FROM penerimaan_kiriman r, ${JT} WHERE r.kiriman_id = ? AND j.id = ?)`, [a.p_id, i.id]);
    const tersedia = await hitung(k, `CAST(? AS ${D}) - CAST(? AS ${D})`, [i.qty, lama]);
    if (await benar(k, `CAST(? AS ${D}) + CAST(? AS ${D}) + CAST(? AS ${D}) > CAST(? AS ${D})`, [baik, rusak, salah, tersedia])) throw new GalatRpc(`Jumlah melebihi sisa kiriman: ${i.nama}`);
    const adaSelisih = await benar(k, `CAST(? AS ${D}) + CAST(? AS ${D}) > 0 OR CAST(? AS ${D}) < CAST(? AS ${D})`, [rusak, salah, baik, tersedia]);
    if (adaSelisih && trim(a.p_catatan).length < 3) throw new GalatRpc("Catatan wajib untuk selisih/rusak/salah");
    if ((await benar(k, `CAST(? AS ${D}) + CAST(? AS ${D}) > 0`, [rusak, salah])) && foto == null) throw new GalatRpc("Foto wajib untuk barang rusak atau salah");
    if (await benar(k, `CAST(? AS ${D}) > 0`, [baik])) await geserStok(k, kr.mode as string, kr.outlet_id as string, i.bahan_id as string, await hitung(k, `CAST(? AS ${D}) * CAST(? AS ${D})`, [baik, i.konversi]), "kiriman_masuk", a.p_id, kr.nomor as string);
    await k.c.query(`UPDATE item_kiriman SET qty_diterima = COALESCE(qty_diterima, 0) + CAST(? AS ${D}) WHERE id = ?`, [baik, i.id]);
  }
  const nm = (await satu(k, "SELECT nama FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid]))?.nama;
  if (nm == null) throw new GalatRpc("Akun penerima tidak aktif");
  const rid = (await sisip(k, "penerimaan_kiriman", { client_id: a.p_client, kiriman_id: a.p_id, outlet_id: kr.outlet_id, penerima_id: k.uid, penerima_nama: nm, items, catatan: potong(a.p_catatan, 1000), foto_path: foto })).id as string;
  const lengkap = !(await satu(k, "SELECT 1 FROM item_kiriman WHERE kiriman_id = ? AND COALESCE(qty_diterima, 0) < qty LIMIT 1", [a.p_id]));
  const total = Number((await satu(k, `SELECT ${totalDiterima} t`, [a.p_id]))!.t);
  await ubah(k, "kiriman", "id = ?", [a.p_id], (l) => ({
    nama_penerima: nm, diterima_oleh: k.uid, total_kirim: Number(l.total_kirim) === 0 ? l.total : l.total_kirim, total,
    status: lengkap ? "diterima" : "dikirim", pemeriksaan_status: lengkap ? "selesai" : "selisih", diterima_at: sekarangMysql(new Date()),
  }));
  return rid;
}

/** terima_kiriman(p_id, p_items, p_penerima) — formulir lama → periksa_kiriman */
export async function terimaKiriman(k: Konteks, a: { p_id: string; p_items: unknown; p_penerima: string | null }) {
  const src = Array.isArray(a.p_items) ? (a.p_items as Json[]) : null;
  const xs = src == null || !src.length ? null : src.map((j) => ({ id: j.id == null ? null : String(j.id), baik: j.qty_diterima == null ? null : Number(angka(j.qty_diterima)), rusak: 0, salah: 0 }));
  await periksaKiriman(k, { p_id: a.p_id, p_client: crypto.randomUUID(), p_items: xs, p_catatan: "Penerimaan melalui formulir lama", p_foto: null });
  return null;
}

/** batal_kiriman(p_id) */
export async function batalKiriman(k: Konteks, a: { p_id: string }) {
  if (!k.uid || !(await gudangPusat(k))) throw new GalatRpc("Hanya Admin Gudang / Pusat");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!kr || !["draft", "dikirim"].includes(kr.status as string)) throw new GalatRpc("Kiriman tidak bisa dibatalkan");
  if (await satu(k, "SELECT 1 FROM penerimaan_kiriman WHERE kiriman_id = ? LIMIT 1", [a.p_id])) throw new GalatRpc("Kiriman sudah diperiksa; selesaikan selisih melalui pemeriksaan");
  if (kr.status === "dikirim") for (const i of await q(k, "SELECT * FROM item_kiriman WHERE kiriman_id = ?", [a.p_id]))
    await geserStok(k, kr.mode as string, null, i.bahan_id as string, await hitung(k, `CAST(? AS ${D}) * CAST(? AS ${D})`, [i.qty, i.konversi]), "kiriman_batal", a.p_id, kr.nomor as string);
  await ubah(k, "kiriman", "id = ?", [a.p_id], { status: "batal" });
  return null;
}

/** selesaikan_selisih_kiriman(p_id, p_tindakan, p_retur, p_catatan) */
export async function selesaikanSelisihKiriman(k: Konteks, a: { p_id: string; p_tindakan: string | null; p_retur: unknown; p_catatan: string | null }) {
  if (!(await gudangPusat(k)) || !k.uid) throw new GalatRpc("Hanya pengelola gudang");
  if (a.p_tindakan == null || !["susulan", "koreksi"].includes(a.p_tindakan) || trim(a.p_catatan).length < 3) throw new GalatRpc("Isi tindakan dan alasan penyelesaian");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!kr || kr.status !== "dikirim" || kr.pemeriksaan_status !== "selisih") throw new GalatRpc("Tidak ada selisih terbuka");
  if (!Array.isArray(a.p_retur)) throw new GalatRpc("Daftar retur tidak valid");
  const retur = a.p_retur as Json[];
  const ids = retur.map((x) => (x?.id == null ? null : String(x.id)));
  if (new Set(ids).size !== ids.length) throw new GalatRpc("Retur berulang");
  for (const x of ids) if (!(await satu(k, "SELECT 1 FROM item_kiriman WHERE id = ? AND kiriman_id = ?", [uuid(x), a.p_id]))) throw new GalatRpc("Item retur tidak valid");
  let child: string | null = null;
  if (a.p_tindakan === "susulan") {
    const nmP = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
    child = (await sisip(k, "kiriman", { outlet_id: kr.outlet_id, kiriman_induk_id: a.p_id, pengirim: nmP, catatan: `Susulan ${kr.nomor}: ${a.p_catatan}` })).id as string;
  }
  for (const i of await q(k, "SELECT * FROM item_kiriman WHERE kiriman_id = ? ORDER BY id", [a.p_id])) {
    const fisik = await hitung(k, `(SELECT COALESCE(SUM(j.rusak), 0) FROM penerimaan_kiriman r, ${JT} WHERE r.kiriman_id = ? AND j.id = ?)`, [a.p_id, i.id]);
    const x = retur.find((z) => String(z.id) === i.id);
    const jumlah = x?.qty == null ? "0" : angka(x.qty)!;
    if (await benar(k, `CAST(? AS ${D}) < 0 OR CAST(? AS ${D}) > CAST(? AS ${D})`, [jumlah, jumlah, fisik])) throw new GalatRpc("Retur melebihi barang rusak/salah yang tercatat");
    if (await benar(k, `CAST(? AS ${D}) > 0`, [jumlah]))
      await geserStok(k, kr.mode as string, null, i.bahan_id as string, await hitung(k, `CAST(? AS ${D}) * CAST(? AS ${D})`, [jumlah, i.konversi]), "koreksi", a.p_id, `${kr.nomor} retur fisik dikonfirmasi: ${a.p_catatan}`);
    if (child != null && (await benar(k, `CAST(? AS ${D}) > COALESCE(CAST(? AS ${D}), 0)`, [i.qty, i.qty_diterima])))
      await sisip(k, "item_kiriman", { kiriman_id: child, bahan_id: i.bahan_id, nama: i.nama, satuan: i.satuan, konversi: i.konversi, qty: await hitung(k, `CAST(? AS ${D}) - COALESCE(CAST(? AS ${D}), 0)`, [i.qty, i.qty_diterima]), harga: i.harga });
  }
  const { jsonbTeks } = await import("./umum");
  const total = Number((await satu(k, `SELECT ${totalDiterima} t`, [a.p_id]))!.t);
  await ubah(k, "kiriman", "id = ?", [a.p_id], { status: "diterima", pemeriksaan_status: "selesai", penyelesaian: `${a.p_tindakan}: ${a.p_catatan} | retur fisik: ${jsonbTeks(retur)}`, total });
  await catatLog(k, "selesaikan_selisih", "kiriman", a.p_id, null, { tindakan: a.p_tindakan, retur, catatan: a.p_catatan, susulan: child });
  return child;
}

/** atur_harga_jual_gudang(p_bahan, p_harga, p_lama) → gudang_internal.harga */
export async function aturHargaJualGudang(k: Konteks, a: { p_bahan: string; p_harga: number | null; p_lama: number | null }) {
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin gudang/pusat/owner aktif");
  if (a.p_harga == null || a.p_harga < 0 || a.p_harga > 1e12) throw new GalatRpc("Harga jual tidak valid");
  const b = await satu(k, "SELECT * FROM bahan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [a.p_bahan]);
  if (!b) throw new GalatRpc("Bahan tidak ditemukan");
  const lama = b.harga_jual_gudang == null ? null : Number(b.harga_jual_gudang);
  if (lama !== (a.p_lama == null ? null : Number(a.p_lama))) throw new GalatRpc("Harga sudah berubah. Muat ulang dahulu");
  await ubah(k, "bahan", "id = ?", [b.id], { harga_jual_gudang: a.p_harga });
  await catatLog(k, "harga_jual_gudang", "bahan", b.id as string, { harga: lama }, { harga: a.p_harga });
  return null;
}

/** atur_pemeriksa_kiriman(p_id, p_nama) → gudang_internal.pemeriksa */
export async function aturPemeriksaKiriman(k: Konteks, a: { p_id: string; p_nama: string | null }) {
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Tidak berwenang");
  const nm = trim(a.p_nama);
  if ([...nm].length < 2 || [...nm].length > 100) throw new GalatRpc("Isi nama pemeriksa");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!kr || kr.status !== "draft") throw new GalatRpc("Pemeriksa hanya diatur sebelum pengiriman");
  await ubah(k, "kiriman", "id = ?", [a.p_id], { pemeriksa_nama: nm, diperiksa_at: sekarangMysql(new Date()) });
  await catatLog(k, "pemeriksa_kiriman", "kiriman", a.p_id, null, { nama: nm });
  return null;
}

/** atur_penyesuaian_invoice(p_id, p_nilai, p_keterangan, p_versi) → gudang_internal.invoice */
export async function aturPenyesuaianInvoice(k: Konteks, a: { p_id: string; p_nilai: number | null; p_keterangan: string | null; p_versi: number | null }) {
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin gudang/pusat/owner aktif");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!kr || kr.status !== "diterima" || kr.pemeriksaan_status !== "selesai") throw new GalatRpc("Selesaikan pemeriksaan barang dahulu sebelum penyesuaian invoice");
  const ket = a.p_keterangan ?? "";
  if (a.p_nilai == null || Math.abs(a.p_nilai) > 1e12 || [...ket].length > 500 || (a.p_nilai !== 0 && trim(ket).length < 3)) throw new GalatRpc("Nilai/alasan penyesuaian tidak valid");
  const inv = await satu(k, "SELECT terbit FROM dokumen_kiriman_gudang WHERE kiriman_id = ? AND jenis = 'invoice' AND terbit IS NOT NULL", [a.p_id]);
  if (inv) {
    const t = typeof inv.terbit === "string" ? JSON.parse(inv.terbit) : inv.terbit;
    if ((t?.basis ?? null) !== (await basisDokumen(k, a.p_id))) throw new GalatRpc("Periksa ulang dokumen invoice setelah perubahan barang");
  }
  const ok = await benar(k, `${totalDiterima} + COALESCE((SELECT SUM(COALESCE(CAST(JSON_VALUE(t.v, '$.pajak') AS ${D}), 0) - COALESCE(CAST(JSON_VALUE(t.v, '$.diskon') AS ${D}), 0))
      FROM dokumen_kiriman_gudang d, JSON_TABLE(JSON_EXTRACT(d.terbit, '$.baris.*'), '$[*]' COLUMNS(v JSON PATH '$')) t WHERE d.kiriman_id = ? AND d.jenis = 'invoice'), 0) + ? < 0`, [a.p_id, a.p_id, a.p_nilai]);
  if (ok) throw new GalatRpc("Total invoice tidak boleh negatif");
  const lama = await satu(k, "SELECT * FROM invoice_penyesuaian_gudang WHERE kiriman_id = ? FOR UPDATE", [a.p_id]);
  const versi = lama ? Number(lama.versi) : 0;
  if (a.p_versi !== versi) throw new GalatRpc("Penyesuaian sudah berubah. Muat ulang dahulu");
  if (lama) await ubah(k, "invoice_penyesuaian_gudang", "kiriman_id = ?", [a.p_id], { nilai: a.p_nilai, keterangan: trim(ket), versi: versi + 1, updated_at: sekarangMysql(new Date()) }, "kiriman_id");
  else await sisip(k, "invoice_penyesuaian_gudang", { kiriman_id: a.p_id, nilai: a.p_nilai, keterangan: trim(ket), versi: 1 });
  await catatLog(k, "penyesuaian_invoice", "kiriman", a.p_id, lama ? keJsonPg("invoice_penyesuaian_gudang", lama) : { nilai: null, versi: null, kiriman_id: null, keterangan: null, updated_at: null }, { nilai: a.p_nilai, keterangan: trim(ket) });
  return null;
}

/** atur_telepon_gudang(p_nomor, p_versi) → gudang_internal.telepon_dokumen */
export async function aturTeleponGudang(k: Konteks, a: { p_nomor: string | null; p_versi: number | null }) {
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin Gudang/Pusat/Owner aktif");
  const n = trim(a.p_nomor);
  if ([...n].length < 5 || [...n].length > 40) throw new GalatRpc("Nomor Gudang wajib 5-40 karakter");
  const r = await ubah(k, "pengaturan_dokumen_gudang", "id AND versi = ?", [a.p_versi], (l) => ({ telepon: n, versi: Number(l.versi) + 1 }));
  if (!r.length) throw new GalatRpc("Pengaturan sudah berubah. Muat ulang dahulu");
  await catatLog(k, "telepon_gudang", "pengaturan_dokumen_gudang", null, null, { telepon: n });
  return null;
}

/** outlet_dokumen_gudang(p) → gudang_internal.outlet_dokumen */
export async function outletDokumenGudang(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  let oid = uuid(p.id);
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin Gudang/Pusat/Owner aktif");
  const nama = p.nama == null ? null : String(p.nama);
  if (trim(nama).length < 2 || [...(nama ?? "")].length > 150 || [...String(p.alamat ?? "")].length > 600 || [...String(p.telepon ?? "")].length > 40) throw new GalatRpc("Data outlet tidak valid");
  let o: Json | undefined;
  if (oid != null) {
    o = await satu(k, "SELECT * FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [oid]);
    const v = p.versi == null ? null : Number.parseInt(String(p.versi), 10);
    if (!o || v !== Number(o.profil_versi)) throw new GalatRpc("Outlet sudah berubah. Muat ulang dahulu");
  }
  await kunci(k, "outlet-dokumen-nama");
  if (await satu(k, "SELECT 1 FROM outlet WHERE mode = 'asli' AND deleted_at IS NULL AND LOWER(TRIM(nama)) = LOWER(?) AND NOT (id <=> ?) LIMIT 1", [trim(nama), oid])) throw new GalatRpc("Nama outlet sudah dipakai");
  const isi = { nama: trim(nama), alamat: trim(p.alamat), telepon: trim(p.telepon) };
  if (oid == null) oid = (await sisip(k, "outlet", { ...isi, status: "pembangunan" })).id as string;
  else await ubah(k, "outlet", "id = ?", [oid], (l) => ({ ...isi, profil_versi: Number(l.profil_versi) + 1 }));
  await catatLog(k, "profil_outlet_gudang", "outlet", oid, o ? keJsonPg("outlet", o) : null, p);
  return oid;
}

/** proses_biaya_gudang(p) → gudang_internal.biaya */
export async function prosesBiayaGudang(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Tidak berwenang mengelola biaya gudang");
  let bid: string;
  if (p.aksi === "batal") {
    const b = await satu(k, "SELECT * FROM biaya_gudang WHERE id = ? FOR UPDATE", [uuid(p.id)]);
    if (!b) throw new GalatRpc("Biaya tidak ditemukan");
    if (trim(p.alasan).length < 3) throw new GalatRpc("Isi alasan pembatalan");
    await ubah(k, "biaya_gudang", "id = ?", [b.id], (l) => ({ deleted_at: l.deleted_at ?? sekarangMysql(new Date()), alasan_batal: potong(p.alasan, 500) }));
    bid = b.id as string;
  } else {
    const req = uuid(p.request_id), j = p.jumlah == null ? null : Number(p.jumlah), tgl = p.tanggal == null ? null : String(p.tanggal).slice(0, 10);
    if (req == null || j == null || !Number.isInteger(j) || j <= 0 || j > 1e12 || trim(p.keterangan).length < 3 || tgl == null) throw new GalatRpc("Tanggal, nominal dan keterangan wajib valid");
    const ket = potong(trim(p.keterangan), 500), o = uuid(p.outlet_id);
    const b = await satu(k, "SELECT * FROM biaya_gudang WHERE request_id = ?", [req]);
    if (!b) bid = (await sisip(k, "biaya_gudang", { request_id: req, tanggal: tgl, jumlah: j, keterangan: ket, outlet_id: o, dibuat_oleh: k.uid })).id as string;
    else {
      if (Number(b.jumlah) !== j || String(b.tanggal).slice(0, 10) !== tgl || b.keterangan !== ket || (b.outlet_id ?? null) !== o) throw new GalatRpc("Identitas biaya sudah dipakai untuk data berbeda");
      bid = b.id as string;
    }
  }
  await catatLog(k, "biaya_gudang", "biaya_gudang", bid, null, null);
  return bid;
}

const num = (v: unknown) => (v == null ? null : Number(v));
const jsonKolom = (v: unknown) => (v == null ? null : typeof v === "string" ? JSON.parse(v) : v) as Json | null;
const tsPg = (v: unknown) => (v == null ? null : new Date(String(v).replace(" ", "T") + "Z").toISOString());

/** editor_dokumen_gudang(p) → gudang_internal.editor_dokumen */
export async function editorDokumenGudang(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  const aksi = p.aksi == null ? null : String(p.aksi), j = p.jenis == null ? null : String(p.jenis), kid = uuid(p.id);
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin Gudang/Pusat/Owner aktif");
  if (j == null || !["invoice", "surat-jalan"].includes(j) || aksi == null || !["simpan", "terbit", "arsip", "pulihkan"].includes(aksi)) throw new GalatRpc("Aksi dokumen tidak dikenal");
  const kr = await satu(k, "SELECT * FROM kiriman WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [kid]);
  if (!kr) throw new GalatRpc("Kiriman tidak ditemukan");
  const d = await satu(k, "SELECT * FROM dokumen_kiriman_gudang WHERE kiriman_id = ? AND jenis = ? FOR UPDATE", [kid, j]);
  const dIsi = jsonKolom(d?.isi);
  const versiP = p.versi == null ? null : Number.parseInt(String(p.versi), 10);
  if (versiP !== (d ? Number(d.versi) : 0)) throw new GalatRpc("Dokumen sudah berubah. Muat ulang dahulu");
  let isiBaru: Json;
  if (aksi === "arsip" || aksi === "pulihkan") isiBaru = dIsi ?? {};
  else {
    if (d?.arsip_at != null) throw new GalatRpc("Pulihkan dokumen dari arsip dahulu");
    const tel = p.telepon_gudang == null ? null : String(p.telepon_gudang);
    if ([...String(p.catatan ?? "")].length > 2000 || [...(tel ?? "")].length > 40 || trim(tel).length < 5) throw new GalatRpc("Catatan/nomor Gudang tidak valid");
    const jt = p.jatuh_tempo == null || p.jatuh_tempo === "" ? null : String(p.jatuh_tempo).slice(0, 10);
    if (jt != null && kr.tanggal != null && jt < String(kr.tanggal).slice(0, 10)) throw new GalatRpc("Jatuh tempo tidak boleh sebelum tanggal dokumen");
    const tg = (p.tagih ?? {}) as Json;
    let tagih: unknown = null;
    if (p.tagih_mode === "manual") {
      if (trim(tg.nama).length < 2 || [...String(tg.nama ?? "")].length > 150 || [...String(tg.alamat ?? "")].length > 600 || [...String(tg.telepon ?? "")].length > 40) throw new GalatRpc("Identitas tagihan tidak valid");
      tagih = { nama: trim(tg.nama), alamat: tg.alamat == null ? "" : String(tg.alamat), telepon: tg.telepon == null ? "" : String(tg.telepon) };
    } else if (p.tagih_mode === "sama" || p.tagih_mode === "outlet") {
      const o = await satu(k, "SELECT * FROM outlet WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [p.tagih_mode === "sama" ? kr.outlet_id : uuid(p.tagih_outlet)]);
      if (!o) throw new GalatRpc("Outlet tagihan tidak ditemukan");
      const refresh = p.refresh_identitas === true || p.refresh_identitas === "true";
      if (!refresh && dIsi?.tagih_mode === p.tagih_mode && String(dIsi?.tagih_outlet ?? "") === String(p.tagih_outlet ?? "")) tagih = (dIsi?.identitas as Json | undefined)?.tagih ?? null;
      tagih ??= { nama: o.nama, alamat: o.alamat, telepon: o.telepon };
    } else throw new GalatRpc("Pilih tujuan tagihan");
    const cfg = await satu(k, "SELECT * FROM pengaturan_dokumen_gudang WHERE id");
    let identitas: Json;
    if (dIsi?.identitas != null && !(p.refresh_identitas === true || p.refresh_identitas === "true")) identitas = structuredClone(dIsi.identitas as Json);
    else {
      const o = await satu(k, "SELECT * FROM outlet WHERE id = ?", [kr.outlet_id]);
      const pt = await satu(k, "SELECT nama, email FROM perusahaan LIMIT 1");
      identitas = {
        perusahaan: pt ? { nama: pt.nama, alamat: cfg?.alamat ?? null, email: pt.email, telepon: tel, logo_path: cfg?.logo_path ?? null, judul_ttd: jsonKolom(cfg?.judul_ttd) } : null,
        kirim: { nama: o?.nama ?? null, alamat: o?.alamat ?? null, telepon: o?.telepon ?? null },
      };
    }
    identitas.tagih = tagih;
    if (identitas.perusahaan != null && typeof identitas.perusahaan === "object") (identitas.perusahaan as Json).telepon = tel;
    const baris = (p.baris ?? {}) as Json;
    if (typeof baris !== "object" || Array.isArray(baris)) throw new GalatRpc("Baris barang tidak valid");
    for (const key of Object.keys(baris)) if (!(await satu(k, "SELECT 1 FROM item_kiriman WHERE kiriman_id = ? AND id = ?", [kid, key]))) throw new GalatRpc("Baris barang tidak valid");
    const diterima = kr.status === "diterima" || ["selesai", "selisih"].includes(String(kr.pemeriksaan_status));
    const items = await q(k, "SELECT * FROM item_kiriman WHERE kiriman_id = ? ORDER BY id LOCK IN SHARE MODE", [kid]);
    let totalInv = 0;
    for (const i of items) {
      const v = (baris[i.id as string] ?? {}) as Json;
      if (typeof v !== "object" || Array.isArray(v) || v == null) throw new GalatRpc("Isian baris tidak valid");
      const disc = Number(angka(v.diskon) ?? 0), tax = Number(angka(v.pajak) ?? 0);
      const jumlah = Number(await hitung(k, `ROUND(CAST(? AS ${D}) * ?)`, [diterima ? (i.qty_diterima ?? i.qty) : i.qty, i.harga]));
      if (disc < 0 || tax < 0 || disc > jumlah || tax > 1e12 || !Number.isInteger(disc) || !Number.isInteger(tax)) throw new GalatRpc(`Diskon/pajak harus rupiah bulat, diskon maksimal nilai barang: ${i.nama}`);
      if (j === "surat-jalan" && (disc !== 0 || tax !== 0)) throw new GalatRpc("Diskon/pajak hanya pada invoice");
      totalInv += jumlah - disc + tax;
    }
    const adj = Number((await satu(k, "SELECT nilai FROM invoice_penyesuaian_gudang WHERE kiriman_id = ?", [kid]))?.nilai ?? 0);
    if (j === "invoice" && totalInv + adj < 0) throw new GalatRpc("Total invoice tidak boleh negatif");
    if (aksi === "terbit" && !items.length) throw new GalatRpc("Tambahkan barang sebelum menerbitkan");
    const trimScale = (x: unknown) => { const s = String(x); return Number(s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s); };
    const itemBasis: Json = {};
    for (const x of items) itemBasis[x.id as string] = { qty: trimScale(diterima ? (x.qty_diterima ?? x.qty) : x.qty), harga: num(x.harga) };
    isiBaru = {
      jatuh_tempo: jt == null ? null : String(p.jatuh_tempo), catatan: p.catatan == null ? "" : String(p.catatan), telepon_gudang: tel, tagih_mode: p.tagih_mode ?? null,
      tagih_outlet: p.tagih_outlet == null ? null : String(p.tagih_outlet), identitas, baris, basis: await basisDokumen(k, kid!), item_basis: itemBasis,
    };
  }
  const vers = (d ? Number(d.versi) : 0) + 1;
  const kini = sekarangMysql(new Date());
  const baru = {
    isi: isiBaru, terbit: aksi === "terbit" ? isiBaru : jsonKolom(d?.terbit), versi: vers, terbit_at: aksi === "terbit" ? kini : (d?.terbit_at ?? null),
    arsip_at: aksi === "arsip" ? kini : aksi === "pulihkan" ? null : (d?.arsip_at ?? null),
  };
  if (d) await ubah(k, "dokumen_kiriman_gudang", "kiriman_id = ? AND jenis = ?", [kid, j], { ...baru, updated_at: kini }, ["kiriman_id", "jenis"]);
  else await sisip(k, "dokumen_kiriman_gudang", { kiriman_id: kid, jenis: j, ...baru });
  await sisip(k, "dokumen_kiriman_revisi", { kiriman_id: kid, jenis: j, versi: vers, aksi, isi: isiBaru, oleh: k.uid });
  void tsPg;
  return vers;
}

/** proses_opname_gudang(p) → gudang_internal.opname */
export async function prosesOpnameGudang(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  const aksi = p.aksi == null ? null : String(p.aksi);
  let oid = uuid(p.id);
  if (!(await bolehGudang(k, true))) throw new GalatRpc("Hanya admin gudang/pusat/owner aktif");
  if (Buffer.byteLength(JSON.stringify(p)) > 500000) throw new GalatRpc("Data terlalu besar");
  if (aksi === "buat") {
    const req = uuid(p.request_id);
    if (req == null) throw new GalatRpc("Identitas permintaan wajib");
    const ada = async () => (await satu(k, "SELECT id FROM opname_gudang WHERE request_id = ?", [req]))?.id as string | undefined;
    let x = await ada(); if (x) return x;
    const { hariIniWib } = await import("./dasar");
    const tgl = p.tanggal == null ? null : String(p.tanggal).slice(0, 10);
    if (tgl == null || tgl > hariIniWib()) throw new GalatRpc("Tanggal opname tidak valid");
    await kunci(k, "gudang-stok:asli");
    x = await ada(); if (x) return x;
    if (await satu(k, "SELECT 1 FROM stok WHERE mode = 'asli' AND outlet_id IS NULL GROUP BY bahan_id HAVING COUNT(*) > 1 LIMIT 1")) throw new GalatRpc("Ada stok duplikat. Periksa data gudang dahulu");
    const nm = (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null;
    oid = (await sisip(k, "opname_gudang", { request_id: req, tanggal: tgl, dibuat_oleh: k.uid, nama_petugas: nm })).id as string;
    for (const b of await q(k, `SELECT b.id, b.nama, b.satuan_pakai, COALESCE(s.jumlah, 0) sistem, s.updated_at, NULLIF(b.harga_pokok, 0) hpp FROM bahan b
        LEFT JOIN stok s ON s.bahan_id = b.id AND s.mode = 'asli' AND s.outlet_id IS NULL WHERE b.mode = 'asli' AND b.deleted_at IS NULL`))
      await sisip(k, "item_opname_gudang", { opname_id: oid, bahan_id: b.id, nama: b.nama, satuan: b.satuan_pakai, sistem: b.sistem, stok_at: b.updated_at, hpp: b.hpp });
    return oid;
  }
  const d = await satu(k, "SELECT * FROM opname_gudang WHERE id = ? FOR UPDATE", [oid]);
  if (!d) throw new GalatRpc("Opname tidak ditemukan");
  if (aksi === "final" && d.status === "final") return oid;
  const versi = p.versi == null ? null : Number.parseInt(String(p.versi), 10);
  if (d.status !== "draft" || Number(d.versi) !== versi) throw new GalatRpc("Draft sudah berubah. Muat ulang");
  if (aksi === "simpan") {
    const items = p.items;
    if (!Array.isArray(items)) throw new GalatRpc("Format hitungan tidak valid");
    const ids = (items as Json[]).map((z) => (z?.bahan_id == null ? null : String(z.bahan_id)));
    if (new Set(ids).size !== ids.length) throw new GalatRpc("Bahan berulang");
    for (const x of items as Json[]) {
      const f = x.fisik == null ? null : String(x.fisik);
      if (f != null && ["NaN", "Infinity", "-Infinity"].includes(f)) throw new GalatRpc("Jumlah fisik tidak boleh negatif");
      const fa = angka(x.fisik);
      if (fa != null && (await benar(k, `CAST(? AS ${D}) < 0 OR CAST(? AS ${D}) > 1000000000000`, [fa, fa]))) throw new GalatRpc("Jumlah fisik tidak boleh negatif");
      if (!(await satu(k, "SELECT 1 FROM item_opname_gudang WHERE opname_id = ? AND bahan_id = ?", [oid, uuid(x.bahan_id)]))) throw new GalatRpc("Bahan bukan milik draft");
      await ubah(k, "item_opname_gudang", "opname_id = ? AND bahan_id = ?", [oid, uuid(x.bahan_id)], { fisik: fa, alasan: potong(x.alasan ?? "", 500) });
    }
    await ubah(k, "opname_gudang", "id = ?", [oid], (l) => ({ catatan: potong(p.catatan ?? "", 2000), versi: Number(l.versi) + 1 }));
  } else if (aksi === "batal") await ubah(k, "opname_gudang", "id = ?", [oid], (l) => ({ status: "batal", versi: Number(l.versi) + 1 }));
  else if (aksi === "final") {
    await kunci(k, "gudang-stok:asli");
    if (!(await satu(k, "SELECT 1 FROM item_opname_gudang WHERE opname_id = ? AND fisik IS NOT NULL LIMIT 1", [oid]))) throw new GalatRpc("Isi minimal satu hasil hitungan");
    for (const it of await q(k, "SELECT * FROM item_opname_gudang WHERE opname_id = ? AND fisik IS NOT NULL ORDER BY bahan_id FOR UPDATE", [oid])) {
      const s = await satu(k, "SELECT jumlah, updated_at FROM stok WHERE mode = 'asli' AND outlet_id IS NULL AND bahan_id = ? FOR UPDATE", [it.bahan_id]);
      const samaStok = await benar(k, `COALESCE(CAST(? AS ${D}), 0) = CAST(? AS ${D})`, [s?.jumlah ?? null, it.sistem]);
      if (!samaStok || String(s?.updated_at ?? "") !== String(it.stok_at ?? "")) throw new GalatRpc(`Stok ${it.nama} bergerak sejak draft dibuat. Buat draft baru dan hitung ulang bahan ini`);
      const beda = await benar(k, `CAST(? AS ${D}) <> CAST(? AS ${D})`, [it.fisik, it.sistem]);
      if (beda && trim(String(it.alasan ?? "") + String(d.catatan ?? "")).length < 3 && it.alasan != null && d.catatan != null) throw new GalatRpc(`Isi alasan selisih untuk ${it.nama}`);
      if (beda) await geserStok(k, "asli", null, it.bahan_id as string, await hitung(k, `CAST(? AS ${D}) - CAST(? AS ${D})`, [it.fisik, it.sistem]), "opname", oid, it.alasan == null ? null : `Opname gudang: ${it.alasan}`);
    }
    await ubah(k, "opname_gudang", "id = ?", [oid], (l) => ({ status: "final", final_at: sekarangMysql(new Date()), versi: Number(l.versi) + 1 }));
  } else throw new GalatRpc("Aksi tidak dikenal");
  await catatLog(k, `opname_gudang_${aksi}`, "opname_gudang", oid, null, null);
  return oid;
}

// ---------------- subsidi (promo_internal) ----------------
/** batal_bayar_subsidi(p) → promo_internal.batal_bayar */
export async function batalBayarSubsidi(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  const { akunting: promoAkunting } = await import("./promo-baca");
  if (!(await promoAkunting(k))) throw new GalatRpc("Hanya Accounting/Pusat");
  const alasan = p.alasan == null ? null : trim(p.alasan);
  const id = uuid(p.id);
  const x = await satu(k, "SELECT * FROM promo_internal__tagihan WHERE id = (SELECT tagihan_id FROM promo_internal__pelunasan WHERE id = ?) FOR UPDATE", [id]);
  const b = await satu(k, "SELECT * FROM promo_internal__pelunasan WHERE id = ? FOR UPDATE", [id]);
  if (!b || alasan == null || [...alasan].length < 3 || [...alasan].length > 500) throw new GalatRpc("Isi alasan koreksi pembayaran");
  if (b.batal_at != null) return null;
  const versi = p.versi == null ? null : Number.parseInt(String(p.versi), 10);
  if ((x ? Number(x.versi) : null) !== versi) throw new GalatRpc("Data berubah. Muat ulang");
  const sisa = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) s FROM promo_internal__pelunasan WHERE tagihan_id = ? AND batal_at IS NULL", [x!.id]))!.s) - Number(b.jumlah);
  if (sisa < 0) throw new GalatRpc("Batalkan pengembalian terkait terlebih dahulu");
  await ubah(k, "promo_internal__pelunasan", "id = ?", [b.id], { batal_at: sekarangMysql(new Date()), batal_oleh: k.uid, alasan_batal: alasan });
  await ubah(k, "promo_internal__tagihan", "id = ?", [x!.id], (l) => ({ versi: Number(l.versi) + 1 }));
  await catatLog(k, "batal_bayar_subsidi", "subsidi", x!.id as string, keJsonPg("promo_internal__pelunasan", b), { alasan });
  return null;
}

/** bayar_tagihan_subsidi(p) → promo_internal.bayar_tagihan */
export async function bayarTagihanSubsidi(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  const { akunting: promoAkunting } = await import("./promo-baca");
  if (!(await promoAkunting(k))) throw new GalatRpc("Hanya Accounting/Pusat");
  const x = await satu(k, "SELECT * FROM promo_internal__tagihan WHERE id = ? FOR UPDATE", [uuid(p.id)]);
  if (!x) throw new GalatRpc("Tagihan tidak ditemukan");
  const i = uuid(p.request_id);
  const j = p.jumlah == null ? null : Number(p.jumlah), tgl = p.tanggal == null ? null : String(p.tanggal).slice(0, 10);
  const file = p.bukti == null ? null : String(p.bukti), cat = p.catatan == null ? null : trim(p.catatan);
  const b = i == null ? undefined : await satu(k, "SELECT * FROM promo_internal__pelunasan WHERE id = ?", [i]);
  if (b) {
    if (b.tagihan_id !== x.id || Number(b.jumlah) !== j || String(b.tanggal).slice(0, 10) !== tgl || (b.bukti ?? null) !== file || (b.catatan ?? null) !== cat) throw new GalatRpc("ID pembayaran sudah digunakan");
    return b.id as string;
  }
  const versi = p.versi == null ? null : Number.parseInt(String(p.versi), 10);
  if (Number(x.versi) !== versi) throw new GalatRpc("Data berubah. Muat ulang sebelum mencatat pembayaran");
  const { hariIniWib } = await import("./dasar");
  if (i == null || j == null || j === 0 || tgl == null || tgl > hariIniWib() || cat == null || [...cat].length < 3 || [...cat].length > 500) throw new GalatRpc("Isi tanggal, nominal dan catatan pembayaran");
  if (file == null || file.split("/")[0] !== k.uid || !(await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = 'subsidi-bukti' AND BINARY name = ?", [file]))) throw new GalatRpc("Unggah bukti pembayaran/pengembalian terlebih dahulu");
  const terbayar = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) s FROM promo_internal__pelunasan WHERE tagihan_id = ? AND batal_at IS NULL", [x.id]))!.s);
  const st = (await satu(k, "SELECT status FROM transaksi WHERE id = ?", [x.transaksi_id]))?.status;
  const target = st === "lunas" ? Number(x.nominal) : 0; // baris tak ada → NULL; GREATEST(NULL, 0) = 0 di PG
  if (j > 0 && j > Math.max(target - terbayar, 0)) throw new GalatRpc("Pembayaran melebihi sisa tagihan");
  if (j < 0 && -j > terbayar) throw new GalatRpc("Pengembalian melebihi pembayaran bersih");
  await sisip(k, "promo_internal__pelunasan", { id: i, tagihan_id: x.id, tanggal: tgl, jumlah: j, bukti: file, catatan: cat, oleh: k.uid });
  await ubah(k, "promo_internal__tagihan", "id = ?", [x.id], (l) => ({ versi: Number(l.versi) + 1 }));
  await catatLog(k, "bayar_subsidi", "subsidi", x.id as string, null, p);
  return i;
}

/** edit_tagihan_subsidi(p) → promo_internal.edit_tagihan */
export async function editTagihanSubsidi(k: Konteks, a: { p: Json }) {
  const p = a.p ?? {};
  const { akunting: promoAkunting } = await import("./promo-baca");
  if (!(await promoAkunting(k))) throw new GalatRpc("Hanya Accounting/Pusat");
  const x = await satu(k, "SELECT * FROM promo_internal__tagihan WHERE id = ? FOR UPDATE", [uuid(p.id)]);
  if (!x) throw new GalatRpc("Tagihan tidak ditemukan");
  const versi = p.versi == null ? null : Number.parseInt(String(p.versi), 10);
  if (Number(x.versi) !== versi) throw new GalatRpc("Data berubah. Muat ulang");
  if (!(await satu(k, "SELECT 1 FROM transaksi WHERE id = ? AND status = 'lunas'", [x.transaksi_id]))) throw new GalatRpc("Transaksi void/hapus; selesaikan pengembalian melalui catatan pembayaran");
  const n = p.nominal == null ? null : Number(p.nominal), nama = p.nama == null ? null : trim(p.nama), alasan = p.alasan == null ? null : trim(p.alasan);
  if (n == null || n < 0 || nama == null || [...nama].length < 1 || [...nama].length > 120 || alasan == null || [...alasan].length < 3 || [...alasan].length > 500) throw new GalatRpc("Isi nama, nominal dan alasan koreksi (min. 3 huruf)");
  const bayar = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) s FROM promo_internal__pelunasan WHERE tagihan_id = ? AND batal_at IS NULL", [x.id]))!.s);
  if (n < bayar) throw new GalatRpc("Nominal di bawah pembayaran bersih. Catat pengembalian/koreksi pembayaran terlebih dahulu");
  const [baru] = await ubah(k, "promo_internal__tagihan", "id = ?", [x.id], (l) => ({ nama, nominal: n, catatan: potong(p.catatan ?? "", 1000), versi: Number(l.versi) + 1 }));
  await catatLog(k, "koreksi_subsidi", "subsidi", x.id as string, keJsonPg("promo_internal__tagihan", x), { ...keJsonPg("promo_internal__tagihan", baru), alasan });
  return null;
}
