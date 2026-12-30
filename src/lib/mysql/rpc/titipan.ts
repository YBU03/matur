// M1: port RPC titipan_masuk (ubah/hapus catatan titipan) + trigger terkait.
import { aturanTutupBuku, GalatRpc, q, satu, tglOp, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, keJsonPg, kunci, peranDiOutlet } from "./umum";
import { panjang, trimPg } from "./pengguna";
import { hapus, ubah } from "./tulis";

/** matur_internal.boleh_kelola_titipan(o) */
export async function bolehKelolaTitipan(k: Konteks, o: string) {
  return (await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "finance"])) || (await peranDiOutlet(k, o, ["kasir", "spv"]))
    || ((await punyaPeran(k, ["hrd"])) && (await bolehOutlet(k, o)));
}

/** matur_internal.terjual_barang_titipan(o, barang, sampai) — jumlah terjual (POS + produk keluar) s.d. hari operasional `sampai`. */
export async function terjualBarangTitipan(k: Konteks, o: string, barang: string, sampai: string) {
  const tb = await aturanTutupBuku(k);
  const pos = await q(k, `SELECT i.qty * it.qty jml, t.created_at FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id JOIN isi_titipan it ON it.menu_id = i.menu_id
    WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND it.barang_id = ?`, [o, barang]);
  let total = 0;
  for (const r of pos) if (tglOp(new Date(String(r.created_at).replace(" ", "T") + "Z"), tb) <= sampai) total += Number(r.jml);
  const keluar = await satu(k, `SELECT COALESCE(SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(x.v, '$.qty')) AS DECIMAL(38,10)) * it.qty), 0) jml
    FROM produk_keluar pk JOIN JSON_TABLE(pk.items, '$[*]' COLUMNS (v JSON PATH '$')) x JOIN isi_titipan it ON it.menu_id = JSON_UNQUOTE(JSON_EXTRACT(x.v, '$.menu_id'))
    WHERE pk.outlet_id = ? AND pk.mode = 'asli' AND pk.deleted_at IS NULL AND it.barang_id = ? AND pk.tanggal <= ?`, [o, barang, sampai]);
  return total + Number(keluar?.jml ?? 0);
}

const hariIniWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const kiri = (v: string, nn: number) => [...v].slice(0, nn).join("");

/** ubah_titipan_masuk(p_id, p_qty, p_tanggal, p_jenis, p_catatan) */
export async function ubahTitipanMasuk(k: Konteks, a: { p_id: string; p_qty: number | null; p_tanggal: string | null; p_jenis: string | null; p_catatan: string | null }) {
  let j = trimPg(a.p_jenis) || "masuk";
  const c = kiri(trimPg(a.p_catatan), 200) || null;
  const r = await satu(k, "SELECT * FROM titipan_masuk WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!r) throw new GalatRpc("Catatan titipan tidak ditemukan");
  if (!(await bolehKelolaTitipan(k, r.outlet_id as string))) throw new GalatRpc("Anda tidak punya akses mengelola titipan di outlet ini");
  if (!["masuk", "retur", "rusak", "koreksi"].includes(j)) throw new GalatRpc("Jenis pencatatan tidak valid");
  let qty = a.p_qty ?? 0;
  if (qty === 0) throw new GalatRpc("Jumlah tidak boleh 0");
  if (a.p_tanggal == null || a.p_tanggal > hariIniWib()) throw new GalatRpc("Tanggal tidak valid");
  if ((j === "retur" || j === "rusak") && qty > 0) qty = -qty;
  if (j === "masuk" && qty < 0) j = "koreksi";
  if ((qty < 0 || j !== "masuk") && panjang(c ?? "") < 3) throw new GalatRpc("Catatan wajib untuk retur/rusak/koreksi (min. 3 huruf)");
  await kunci(k, `titipan:${r.outlet_id}:${r.barang_id ?? r.menu_id}`);
  if (qty < 0 && qty < Number(r.qty) && (j === "retur" || j === "rusak")) {
    let sisa: number, jual: number;
    if (r.barang_id != null) {
      sisa = Number((await satu(k, "SELECT COALESCE(SUM(qty), 0) s FROM titipan_masuk WHERE outlet_id = ? AND barang_id = ? AND id <> ?", [r.outlet_id, r.barang_id, r.id]))!.s);
      jual = await terjualBarangTitipan(k, r.outlet_id as string, r.barang_id as string, a.p_tanggal);
    } else {
      sisa = Number((await satu(k, "SELECT COALESCE(SUM(qty), 0) s FROM titipan_masuk WHERE outlet_id = ? AND menu_id = ? AND id <> ?", [r.outlet_id, r.menu_id, r.id]))!.s);
      jual = Number((await satu(k, `SELECT COALESCE(SUM(i.qty), 0) s FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id
        WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND i.menu_id = ?`, [r.outlet_id, r.menu_id]))!.s);
    }
    if (-qty > Math.max(sisa - jual, 0)) throw new GalatRpc("Retur/rusak melebihi sisa titipan");
  }
  await ubah(k, "titipan_masuk", "id = ?", [r.id], { qty, tanggal: a.p_tanggal, jenis: j, catatan: c });
  await catatLog(k, "ubah_titipan", "titipan_masuk", String(r.id), keJsonPg("titipan_masuk", r), { qty, tanggal: a.p_tanggal, jenis: j, catatan: c });
  return { ok: "Catatan titipan diperbarui." };
}

/** hapus_titipan_masuk(p_id, p_alasan) */
export async function hapusTitipanMasuk(k: Konteks, a: { p_id: string; p_alasan: string | null }) {
  const r = await satu(k, "SELECT * FROM titipan_masuk WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!r) throw new GalatRpc("Catatan titipan tidak ditemukan");
  if (!(await bolehKelolaTitipan(k, r.outlet_id as string))) throw new GalatRpc("Anda tidak punya akses mengelola titipan di outlet ini");
  await hapus(k, "titipan_masuk", "id = ?", [r.id]);
  await catatLog(k, "hapus_titipan", "titipan_masuk", String(r.id), keJsonPg("titipan_masuk", r), { alasan: kiri(trimPg(a.p_alasan), 200) || null });
  return { ok: "Catatan titipan dihapus." };
}
