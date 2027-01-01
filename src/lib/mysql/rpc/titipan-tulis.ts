// M3: port RPC tulis titipan — barang/isi titipan, jadikan/keluarkan titipan, HPP titipan, produk keluar (marketing)
// + trigger matur_internal.cek_titipan (titipan_masuk BEFORE INSERT).
import { catatOutlet } from "../siaran";
import { GalatRpc, hariIniWib, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, keJsonPg, kunci, peranDiOutlet } from "./umum";
import { panjang, trimPg } from "./pengguna";
import { boolPg, intPg, numericPg, uuidPg } from "./cast-pg";
import { hapus, sisip, ubah } from "./tulis";
import { geserStok } from "./pos-checkout";
import { terjualBarangTitipan } from "./titipan";

type Json = Record<string, unknown>;
const kiri = (v: string, nn: number) => [...v].slice(0, nn).join("");
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const kosongNull = (v: unknown) => { const s = teks(v); return s == null || s === "" ? null : s; };
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const negasi = (s: string) => (s.startsWith("-") ? s.slice(1) : `-${s}`);
const BOLEH = "Hanya Owner/Admin Pusat/Finance/HRD/Admin Gudang";
/** matur_internal.boleh_atur_titipan */
const bolehAturTitipan = (k: Konteks) => punyaPeran(k, ["owner", "admin_pusat", "finance", "hrd", "admin_gudang"]);

/** matur_internal.sinkron_harga_titip(menu) */
export async function sinkronHargaTitip(k: Konteks, menu: string) {
  const x = await satu(k, "SELECT ROUND(SUM(i.qty * b.harga)) hpp FROM isi_titipan i JOIN barang_titipan b ON b.id = i.barang_id WHERE i.menu_id = ?", [menu]);
  if (x?.hpp == null) return;
  await ubah(k, "menu", "id = ? AND NOT (harga_titip <=> ?)", [menu, String(x.hpp)], { harga_titip: String(x.hpp) });
}

/** trigger matur_internal.cek_titipan (BEFORE INSERT titipan_masuk) */
export async function cekTitipanMasuk(k: Konteks, b: Json) {
  b.jenis ??= "masuk";
  const qty = Number(b.qty);
  if (qty === 0 || String(b.tanggal) > hariIniWib()) throw new GalatRpc("Jumlah/tanggal titipan tidak valid");
  if (b.barang_id != null) { if (!(await satu(k, "SELECT 1 FROM barang_titipan WHERE id = ? AND aktif", [b.barang_id]))) throw new GalatRpc("Pilih barang titipan aktif"); }
  else if (!(await satu(k, "SELECT 1 FROM menu WHERE id = ? AND mode = 'asli' AND titipan AND deleted_at IS NULL", [b.menu_id]))) throw new GalatRpc("Pilih menu titipan aktif");
  if (qty < 0 && b.jenis === "masuk") b.jenis = "koreksi";
  if ((qty < 0 || b.jenis !== "masuk") && panjang(String(b.catatan ?? "").trim()) < 3) throw new GalatRpc("Catatan wajib untuk retur/rusak/koreksi");
  if ((b.jenis === "retur" || b.jenis === "rusak") && qty > 0) throw new GalatRpc("Retur/rusak harus mengurangi stok");
  await kunci(k, `titipan:${b.outlet_id}:${b.barang_id ?? b.menu_id}`);
  if (qty < 0 && (b.jenis === "retur" || b.jenis === "rusak")) {
    let sisa: number, jual: number;
    if (b.barang_id != null) {
      sisa = Number((await satu(k, "SELECT COALESCE(SUM(qty), 0) s FROM titipan_masuk WHERE outlet_id = ? AND barang_id = ?", [b.outlet_id, b.barang_id]))!.s);
      jual = await terjualBarangTitipan(k, String(b.outlet_id), String(b.barang_id), String(b.tanggal));
    } else {
      sisa = Number((await satu(k, "SELECT COALESCE(SUM(qty), 0) s FROM titipan_masuk WHERE outlet_id = ? AND menu_id = ?", [b.outlet_id, b.menu_id]))!.s);
      jual = Number((await satu(k, `SELECT COALESCE(SUM(i.qty), 0) s FROM item_transaksi i JOIN transaksi t ON t.id = i.transaksi_id
        WHERE t.outlet_id = ? AND t.mode = 'asli' AND t.status = 'lunas' AND i.menu_id = ?`, [b.outlet_id, b.menu_id]))!.s);
    }
    if (-qty > Math.max(sisa - jual, 0)) throw new GalatRpc("Retur/rusak melebihi sisa titipan");
  }
}

/** simpan_barang_titipan(p) */
export async function simpanBarangTitipan(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  let bid = uuidPg(kosongNull(p.id));
  const nm = kiri(trimPg(teks(p.nama) ?? ""), 80);
  if (!(await bolehAturTitipan(k))) throw new GalatRpc(BOLEH);
  if (panjang(nm) < 2) throw new GalatRpc("Nama barang minimal 2 huruf");
  const harga = numericPg(teks(p.harga));
  if ((harga ?? -1) < 0) throw new GalatRpc("Harga satuan tidak valid");
  if (await satu(k, "SELECT 1 FROM barang_titipan WHERE BINARY LOWER(nama) = BINARY LOWER(?) AND NOT (id <=> ?)", [nm, bid])) throw new GalatRpc(`Barang "${nm}" sudah ada`);
  const ket = kosongNull(teks(p.keterangan) == null ? null : kiri(trimPg(teks(p.keterangan)), 300));
  const aktif = boolPg(teks(p.aktif));
  let lama: Json | undefined;
  if (bid == null) {
    const urutan = intPg(teks(p.urutan)) ?? Number((await satu(k, "SELECT COALESCE(MAX(urutan), 0) + 1 x FROM barang_titipan"))!.x);
    const sat = teks(p.satuan) == null ? null : trimPg(teks(p.satuan)) || null;
    const r = await sisip(k, "barang_titipan", { nama: nm, kelompok: kosongNull(p.kelompok) ?? "snack", satuan: sat ?? "pcs",
      harga: teks(p.harga), produsen_id: uuidPg(kosongNull(p.produsen_id)), produsen: kosongNull(teks(p.produsen) == null ? null : trimPg(teks(p.produsen))), keterangan: ket, aktif: aktif ?? true, urutan });
    bid = String(r.id);
  } else {
    lama = await satu(k, "SELECT * FROM barang_titipan WHERE id = ? FOR UPDATE", [bid]);
    if (!lama) throw new GalatRpc("Barang tidak ditemukan");
    const sat = teks(p.satuan) == null ? null : trimPg(teks(p.satuan)) || null;
    await ubah(k, "barang_titipan", "id = ?", [bid], (l) => ({ nama: nm, kelompok: kosongNull(p.kelompok) ?? l.kelompok, satuan: sat ?? l.satuan, harga: teks(p.harga),
      produsen_id: uuidPg(kosongNull(p.produsen_id)), produsen: kosongNull(teks(p.produsen) == null ? null : trimPg(teks(p.produsen))), keterangan: ket, aktif: aktif ?? l.aktif, updated_at: kini() }));
    for (const m of await q(k, "SELECT menu_id FROM isi_titipan WHERE barang_id = ?", [bid])) await sinkronHargaTitip(k, String(m.menu_id));
  }
  await catatLog(k, "simpan_barang_titipan", "barang_titipan", bid, lama ? keJsonPg("barang_titipan", lama) : null, p);
  return bid;
}

/** hapus_barang_titipan(p_id) */
export async function hapusBarangTitipan(k: Konteks, a: { p_id: string }) {
  if (!(await bolehAturTitipan(k))) throw new GalatRpc(BOLEH);
  const b = await satu(k, "SELECT * FROM barang_titipan WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!b) throw new GalatRpc("Barang tidak ditemukan");
  await catatLog(k, "hapus_barang_titipan", "barang_titipan", String(a.p_id), keJsonPg("barang_titipan", b), null);
  if (await satu(k, "SELECT 1 FROM titipan_masuk WHERE barang_id = ? LIMIT 1", [a.p_id])) {
    await ubah(k, "barang_titipan", "id = ?", [a.p_id], { aktif: false, updated_at: kini() });
    return { ok: "Barang sudah punya riwayat setoran, jadi dinonaktifkan (riwayat tetap utuh)." };
  }
  for (const m of await q(k, "SELECT menu_id FROM isi_titipan WHERE barang_id = ?", [a.p_id])) {
    await hapus(k, "isi_titipan", "menu_id = ? AND barang_id = ?", [m.menu_id, a.p_id], ["menu_id", "barang_id"]);
    await sinkronHargaTitip(k, String(m.menu_id));
  }
  await hapus(k, "barang_titipan", "id = ?", [a.p_id]);
  return { ok: "Barang titipan dihapus." };
}

const isiLama = async (k: Konteks, menu: string) => (await q(k, "SELECT barang_id, qty FROM isi_titipan WHERE menu_id = ?", [menu])).map((r) => ({ barang_id: r.barang_id, qty: Number(r.qty) }));
const rupiah = (v: number) => String(Math.trunc(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** simpan_isi_titipan(p_menu, p_isi) */
export async function simpanIsiTitipan(k: Konteks, a: { p_menu: string; p_isi: unknown }) {
  if (!(await bolehAturTitipan(k))) throw new GalatRpc(BOLEH);
  if (!(await satu(k, "SELECT 1 FROM menu WHERE id = ? AND titipan AND deleted_at IS NULL", [a.p_menu]))) throw new GalatRpc("Pilih menu titipan");
  const isi = a.p_isi ?? [];
  if (!Array.isArray(isi)) throw new GalatRpc("Isi tidak valid");
  const lama = await isiLama(k, a.p_menu);
  await hapus(k, "isi_titipan", "menu_id = ?", [a.p_menu], ["menu_id", "barang_id"]);
  for (const x of isi as Json[]) {
    const qn = numericPg(teks(x?.qty));
    if ((qn ?? 0) <= 0) throw new GalatRpc("Jumlah isi harus lebih dari 0");
    const bid = uuidPg(teks(x?.barang_id));
    const ada = await satu(k, "SELECT qty FROM isi_titipan WHERE menu_id = ? AND barang_id = ?", [a.p_menu, bid]);
    if (ada) { await k.c.query("UPDATE isi_titipan SET qty = qty + CAST(? AS DECIMAL(38,10)) WHERE menu_id = ? AND barang_id = ?", [teks(x.qty), a.p_menu, bid]); await catatOutlet(k, null, ["isi_titipan"]); }
    else await sisip(k, "isi_titipan", { menu_id: a.p_menu, barang_id: bid, qty: teks(x.qty) }, { tanpaId: true });
  }
  await sinkronHargaTitip(k, a.p_menu);
  const hpp = (await satu(k, "SELECT harga_titip FROM menu WHERE id = ?", [a.p_menu]))?.harga_titip;
  await catatLog(k, "simpan_isi_titipan", "menu", a.p_menu, lama, a.p_isi);
  return { ok: hpp == null ? null : `Isi menu disimpan · HPP per porsi ${rupiah(Number(hpp))}`, hpp: hpp == null ? null : Number(hpp) };
}

/** jadikan_titipan → menu_internal.jadikan_titipan */
export async function jadikanTitipan(k: Konteks, a: { p_menu: string; p_harga: number | null; p_produsen?: string | null; p_kelompok?: string | null; p_satuan?: string | null }) {
  const kel = a.p_kelompok === undefined ? "snack" : a.p_kelompok, sat = a.p_satuan === undefined ? "pcs" : a.p_satuan, prod = a.p_produsen ?? null;
  if (k.uid == null || !(await bolehAturTitipan(k))) throw new GalatRpc(BOLEH);
  const harga = a.p_harga == null ? null : Number(a.p_harga);
  if (harga == null || harga < 0 || harga > 100000000) throw new GalatRpc("Harga produsen 0 s.d. 100 juta");
  if (!["dessert", "snack", "lain"].includes(kel ?? "")) throw new GalatRpc("Kelompok harus dessert/snack/lain");
  const ps = panjang(String(sat ?? "").trim());
  if (ps < 1 || ps > 20) throw new GalatRpc("Satuan 1-20 huruf");
  const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [a.p_menu]);
  if (!m) throw new GalatRpc("Menu tidak ditemukan");
  if (m.titipan) throw new GalatRpc("Menu sudah titipan");
  if (await satu(k, "SELECT 1 FROM menu WHERE induk_id = ? AND deleted_at IS NULL LIMIT 1", [m.id])) throw new GalatRpc("Menu berkemasan tidak bisa dijadikan titipan");
  let nmProd: string | null = null;
  if (prod != null) {
    nmProd = (await satu(k, "SELECT nama FROM produsen_titipan WHERE id = ? AND deleted_at IS NULL", [prod]))?.nama ?? null;
    if (nmProd == null) throw new GalatRpc("Produsen tidak ditemukan");
  }
  const lama = (await q(k, "SELECT bahan_id, takaran FROM resep WHERE menu_id = ? AND mode = 'asli' AND deleted_at IS NULL", [m.id])).map((r) => ({ bahan_id: r.bahan_id, takaran: Number(r.takaran) }));
  await ubah(k, "resep", "menu_id = ? AND mode = 'asli' AND deleted_at IS NULL", [m.id], { deleted_at: kini() });
  let br = (await satu(k, "SELECT id FROM barang_titipan WHERE BINARY LOWER(nama) = BINARY LOWER(?) LIMIT 1", [m.nama]))?.id as string | undefined;
  if (br == null) br = String((await sisip(k, "barang_titipan", { nama: m.nama, kelompok: kel, satuan: String(sat).trim(), harga: String(a.p_harga), produsen_id: prod, produsen: nmProd, aktif: true })).id);
  else await ubah(k, "barang_titipan", "id = ?", [br], (l) => ({ harga: String(a.p_harga), aktif: true, produsen_id: prod ?? l.produsen_id, produsen: nmProd ?? l.produsen, updated_at: kini() }));
  await ubah(k, "menu", "id = ?", [m.id], (l) => ({ titipan: true, produsen_id: prod ?? l.produsen_id, produsen: nmProd ?? l.produsen }));
  if (!(await satu(k, "SELECT 1 FROM isi_titipan WHERE menu_id = ? AND barang_id = ?", [m.id, br]))) await sisip(k, "isi_titipan", { menu_id: m.id, barang_id: br, qty: 1 }, { tanpaId: true });
  await sinkronHargaTitip(k, String(m.id));
  await catatLog(k, "jadikan_titipan", "menu", String(m.id), { resep: lama, harga_titip: m.harga_titip == null ? null : Number(m.harga_titip) }, { barang_id: br, harga: harga, produsen_id: prod });
  return { ok: `${m.nama} sekarang produk titipan`, barang_id: br };
}

/** keluarkan_titipan → menu_internal.keluarkan_titipan */
export async function keluarkanTitipan(k: Konteks, a: { p_menu: string; p_arsip_menu?: boolean | null }) {
  const arsip = a.p_arsip_menu === undefined ? false : a.p_arsip_menu;
  if (k.uid == null || !(await bolehAturTitipan(k))) throw new GalatRpc(BOLEH);
  const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL FOR UPDATE", [a.p_menu]);
  if (!m) throw new GalatRpc("Menu tidak ditemukan");
  if (!m.titipan) throw new GalatRpc("Menu ini bukan titipan");
  const isi = await isiLama(k, String(m.id));
  let hapusN = 0, nonaktif = 0, pulih = 0;
  for (const { barang_id: br } of isi) {
    await hapus(k, "isi_titipan", "menu_id = ? AND barang_id = ?", [m.id, br], ["menu_id", "barang_id"]);
    if (await satu(k, "SELECT 1 FROM isi_titipan WHERE barang_id = ? LIMIT 1", [br])) continue;
    if (await satu(k, "SELECT 1 FROM titipan_masuk WHERE barang_id = ? LIMIT 1", [br])) {
      await ubah(k, "barang_titipan", "id = ? AND aktif", [br], { aktif: false, updated_at: kini() }); nonaktif++;
    } else {
      const b = await satu(k, "SELECT * FROM barang_titipan WHERE id = ?", [br]);
      if (b) await catatLog(k, "hapus_barang_titipan", "barang_titipan", String(b.id), keJsonPg("barang_titipan", b), null);
      await hapus(k, "barang_titipan", "id = ?", [br]); hapusN++;
    }
  }
  if (!(await satu(k, "SELECT 1 FROM resep WHERE menu_id = ? AND mode = 'asli' AND deleted_at IS NULL LIMIT 1", [m.id]))) {
    const t = (await satu(k, "SELECT MAX(deleted_at) t FROM resep WHERE menu_id = ? AND mode = 'asli' AND deleted_at IS NOT NULL", [m.id]))?.t;
    if (t != null) pulih = (await ubah(k, "resep", "menu_id = ? AND mode = 'asli' AND deleted_at = ?", [m.id, t], { deleted_at: null })).length;
  }
  await ubah(k, "menu", "id = ?", [m.id], (l) => ({ titipan: false, aktif: arsip ? false : l.aktif }));
  await catatLog(k, "keluarkan_titipan", "menu", String(m.id), { isi, harga_titip: m.harga_titip == null ? null : Number(m.harga_titip), aktif: Boolean(m.aktif) },
    { resep_dipulihkan: pulih, barang_dihapus: hapusN, barang_dinonaktifkan: nonaktif, menu_diarsipkan: arsip });
  return { ok: `${m.nama} dikeluarkan dari titipan` + (arsip ? " dan disembunyikan dari POS" : "") + (pulih > 0 ? " · resep lama dipulihkan" : " · isi resepnya di Resep & HPP Menu"), resep_dipulihkan: pulih };
}

/** edit_hpp_titipan → menu_internal.atur_hpp_titipan */
export async function editHppTitipan(k: Konteks, a: { uid: string; sebelum: number | null; nilai: number | null }) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "finance", "hrd", "admin_gudang"]))) throw new GalatRpc("Tidak berwenang mengedit HPP");
  const v = a.nilai == null ? null : Number(a.nilai);
  if (v == null || v < 0 || v > 100000000 || v !== Math.round(v)) throw new GalatRpc("HPP wajib rupiah bulat 0 sampai 100 juta");
  const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL AND titipan FOR UPDATE", [a.uid]);
  if (!m) throw new GalatRpc("Produk titipan tidak ditemukan");
  if ((m.harga_titip == null ? null : Number(m.harga_titip)) !== (a.sebelum == null ? null : Number(a.sebelum))) throw new GalatRpc("HPP sudah berubah. Muat ulang sebelum menyimpan");
  const isi = await q(k, "SELECT barang_id, qty FROM isi_titipan WHERE menu_id = ?", [m.id]);
  if (isi.length) {
    if (isi.length !== 1) throw new GalatRpc("Menu berisi beberapa barang. Edit harga komponennya melalui Titipan Produk");
    const { barang_id: bid, qty } = isi[0];
    if (Number(qty) !== 1 || (await satu(k, "SELECT 1 FROM isi_titipan WHERE barang_id = ? AND menu_id <> ? LIMIT 1", [bid, m.id]))) throw new GalatRpc("Barang dipakai beberapa porsi/menu. Edit harga satuan melalui Titipan Produk");
    await ubah(k, "barang_titipan", "id = ?", [bid], { harga: String(a.nilai), updated_at: kini() });
  }
  await ubah(k, "menu", "id = ?", [m.id], { harga_titip: String(a.nilai) });
  await catatLog(k, "edit_hpp_titipan", "menu", String(m.id), { harga_titip: m.harga_titip == null ? null : Number(m.harga_titip) }, { harga_titip: v });
  return null;
}

/** catat_produk_keluar(p) — produk keluar untuk marketing (endorse/sampel), potong stok resep. */
export async function catatProdukKeluar(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const o = uuidPg(teks(p.outlet_id));
  if (!((o != null && (await peranDiOutlet(k, o, ["kasir", "barista", "spv"]))) || (await punyaPeran(k, ["owner", "admin_pusat", "finance"])))) throw new GalatRpc("Tidak diizinkan");
  const items = Array.isArray(p.items) ? (p.items as Json[]) : [];
  if (!items.length) throw new GalatRpc("Pilih produknya dulu");
  const out: Json[] = [];
  let th = 0, tj = 0;
  for (const it of items) {
    const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND deleted_at IS NULL", [uuidPg(teks(it.menu_id))]);
    if (!m) throw new GalatRpc("Menu tidak ditemukan");
    const qty = Math.max(intPg(teks(it.qty)) ?? 1, 1);
    const hpp = m.titipan ? Number(m.harga_titip ?? 0)
      : Number((await satu(k, "SELECT ROUND(SUM(r.takaran * b.harga_pokok)) h FROM resep r JOIN bahan b ON b.id = r.bahan_id WHERE r.menu_id = ? AND r.deleted_at IS NULL AND r.varian_id IS NULL", [m.id]))?.h ?? 0);
    out.push({ menu_id: m.id, nama: m.nama, qty, hpp, harga: Number(m.harga_langsung) });
    th += hpp * qty; tj += Number(m.harga_langsung) * qty;
  }
  const r = await sisip(k, "produk_keluar", { outlet_id: o, tanggal: kosongNull(p.tanggal) ?? hariIniWib(), jenis: teks(p.jenis) ?? "endorse",
    penerima: kosongNull(teks(p.penerima) == null ? null : trimPg(teks(p.penerima))), items: out, total_hpp: th, nilai_jual: tj,
    catatan: kosongNull(teks(p.catatan) == null ? null : trimPg(teks(p.catatan))), nama_pembuat: (await satu(k, "SELECT nama FROM pengguna WHERE id = ?", [k.uid]))?.nama ?? null });
  // potong stok resep (tanpa varian) per bahan: jumlah DECIMAL dihitung di SQL agar presisi sama
  const x = out.map(() => "SELECT ? menu_id, ? qty").join(" UNION ALL ");
  const pakai = await q(k, `SELECT r.bahan_id, SUM(r.takaran * x.qty) jml FROM (${x}) x JOIN resep r ON r.menu_id = x.menu_id AND r.deleted_at IS NULL AND r.varian_id IS NULL GROUP BY r.bahan_id`,
    out.flatMap((z) => [z.menu_id, z.qty]));
  for (const j of pakai) await geserStok(k, "asli", o, String(j.bahan_id), negasi(String(j.jml)), "marketing", String(r.id), "Marketing " + (teks(p.penerima) ?? ""));
  return String(r.id);
}

/** hapus_produk_keluar(p_id) */
export async function hapusProdukKeluar(k: Konteks, a: { p_id: string }) {
  const d = await satu(k, "SELECT * FROM produk_keluar WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!d) throw new GalatRpc("Data tidak ditemukan");
  if (!((await punyaPeran(k, ["owner", "admin_pusat", "finance"])) || (await peranDiOutlet(k, String(d.outlet_id), ["spv"])))) throw new GalatRpc("Hanya SPV / Akunting");
  await ubah(k, "produk_keluar", "id = ?", [a.p_id], { deleted_at: kini() });
  for (const r of await q(k, "SELECT bahan_id, SUM(jumlah) jml FROM mutasi_stok WHERE ref_id = ? AND jenis = 'marketing' GROUP BY bahan_id", [a.p_id]))
    await geserStok(k, "asli", String(d.outlet_id), String(r.bahan_id), negasi(String(r.jml)), "koreksi", a.p_id, "Batal marketing");
  return null;
}
