// M5b-3: RPC lain-lain — waste, lembar bantu, status pesanan, terima pembelian, izin diskon, daftar barang,
// simulasi QRIS Outlet Demo, hapus langganan push mati.
import { randomBytes } from "node:crypto";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { bolehOutlet, punyaPeran } from "./izin";
import { catatLog, jsonbTeks, keJsonPg, kunci, peranDiOutlet } from "./umum";
import { hapus, sisip, ubah } from "./tulis";
import { geserStok } from "./pos-checkout";
import { gudangPusat } from "./stok-outlet";
import { samaJsonb } from "./laporan-mitra";

type Json = Record<string, unknown>;
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const jamKini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
function intPg(v: unknown, tipe = "integer"): number | null {
  const s = teks(v); if (s == null) return null;
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type ${tipe}: "${s}"`);
  const n = Number(s);
  if (tipe === "integer" && (n > 2147483647 || n < -2147483648)) throw new GalatRpc(`value "${s}" is out of range for type integer`);
  return n;
}
function numPg(v: unknown): string | null {
  const s = teks(v); if (s == null) return null;
  if (!/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(s)) throw new GalatRpc(`invalid input syntax for type numeric: "${s}"`);
  return s.trim();
}
function uuidPg(v: unknown): string | null {
  const s = teks(v); if (s == null) return null;
  if (!/^\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i.test(s.trim())) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`);
  const h = s.trim().replace(/[{}-]/g, "").toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const negatif = (s: string) => (s.startsWith("-") ? s.slice(1) : s.startsWith("+") ? `-${s.slice(1)}` : `-${s}`);

/** catat_waste(p_outlet, p_bahan, p_jumlah, p_alasan) */
export async function catatWaste(k: Konteks, a: { p_outlet: string | null; p_bahan: string | null; p_jumlah: unknown; p_alasan: string | null }) {
  const j = numPg(a.p_jumlah);
  if (j == null || Number(j) <= 0) throw new GalatRpc("Jumlah harus lebih dari 0");
  if (trimPg(a.p_alasan ?? "") === "") throw new GalatRpc("Alasan wajib diisi");
  if (!((await gudangPusat(k)) || (a.p_outlet != null && (await peranDiOutlet(k, a.p_outlet, ["spv"]))))) throw new GalatRpc("Tidak diizinkan");
  await geserStok(k, "asli", a.p_outlet, a.p_bahan!, negatif(j), "waste", null, `Waste: ${trimPg(a.p_alasan!)}`);
  return null;
}

/** simpan_lembar_bantu(p_outlet, p_bulan, p_kolom, p_isi, p_rumus, p_versi) */
export async function simpanLembarBantu(k: Konteks, a: { p_outlet: string | null; p_bulan: string | null; p_kolom: unknown; p_isi: unknown; p_rumus: unknown; p_versi: number | null }) {
  if (k.uid == null || !(await bolehOutlet(k, a.p_outlet)) || !(await punyaPeran(k, ["owner", "admin_pusat", "finance", "spv"]))) throw new GalatRpc("Anda tidak punya akses mengubah Catatan Harian outlet ini");
  if (a.p_bulan != null && !/^\d{4}-\d{2}$/.test(a.p_bulan)) throw new GalatRpc("Bulan tidak valid");
  const kolom = a.p_kolom ?? [], isi = a.p_isi ?? {}, rumus = a.p_rumus ?? {};
  if (!Array.isArray(kolom) || kolom.length > 8) throw new GalatRpc("Kolom bantu maksimal 8");
  if (!objek(isi) || !objek(rumus)) throw new GalatRpc("Isi tidak valid");
  if ([...jsonbTeks(kolom)].length + [...jsonbTeks(isi)].length + [...jsonbTeks(rumus)].length > 200000) throw new GalatRpc("Isi lembar terlalu besar");
  const r = await satu(k, "SELECT * FROM lembar_bantu_harian WHERE outlet_id = ? AND bulan = ? FOR UPDATE", [a.p_outlet, a.p_bulan]);
  if (r && Number(r.versi) !== (a.p_versi ?? 0)) throw new GalatRpc("Lembar sudah diubah orang lain. Muat ulang halaman lalu ulangi.");
  let v: number;
  if (!r) { await sisip(k, "lembar_bantu_harian", { outlet_id: a.p_outlet, bulan: a.p_bulan, kolom, isi, rumus, versi: 1, updated_by: k.uid, updated_at: jamKini() }, { tanpaId: true }); v = 1; }
  else { v = Number(r.versi) + 1; await ubah(k, "lembar_bantu_harian", "outlet_id = ? AND bulan = ?", [a.p_outlet, a.p_bulan], { kolom, isi, rumus, versi: v, updated_by: k.uid, updated_at: jamKini() }, ["outlet_id", "bulan"]); }
  await catatLog(k, "simpan_lembar_bantu", "lembar_bantu_harian", `${a.p_outlet}:${a.p_bulan}`,
    r ? { kolom: jsonCol(r.kolom), isi: jsonCol(r.isi), rumus: jsonCol(r.rumus), versi: Number(r.versi) } : null,
    { kolom: a.p_kolom ?? null, isi: a.p_isi ?? null, rumus: a.p_rumus ?? null, versi: v });
  return { ok: "Lembar bantu tersimpan.", versi: v };
}

const STATUS_PESANAN = ["baru", "diproses", "siap", "diambil"];
/** ubah_status_pesanan(p_id, p_status) */
export async function ubahStatusPesanan(k: Konteks, a: { p_id: string | null; p_status: string | null }) {
  if (a.p_status != null && !STATUS_PESANAN.includes(a.p_status)) throw new GalatRpc(`invalid input value for enum status_pesanan: "${a.p_status}"`);
  const t = await satu(k, "SELECT id, outlet_id FROM transaksi WHERE id = ? AND status = 'lunas'", [a.p_id]);
  if (!t || !(await peranDiOutlet(k, String(t.outlet_id), ["barista", "kasir", "spv"]))) throw new GalatRpc("Pesanan tidak ditemukan");
  await ubah(k, "transaksi", "id = ? AND status = 'lunas'", [a.p_id], { status_pesanan: a.p_status });
  return null;
}

/** terima_pembelian(p_id) */
export async function terimaPembelian(k: Konteks, a: { p_id: string | null }) {
  if (!(await gudangPusat(k))) throw new GalatRpc("Hanya Admin Gudang/Pusat");
  const g = await satu(k, "SELECT * FROM pembelian WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!g || g.status !== "draft") throw new GalatRpc("Pembelian tidak bisa diterima (bukan draft)");
  const items = await q(k, `SELECT bahan_id, harga, CAST(qty * konversi AS CHAR) masuk,
    CAST(ROUND(harga / GREATEST(konversi, 0.001), 4) AS CHAR) pokok FROM item_pembelian WHERE pembelian_id = ?`, [a.p_id]);
  if (!items.length) throw new GalatRpc("Belum ada barang");
  for (const it of items) {
    await geserStok(k, String(g.mode), null, String(it.bahan_id), String(it.masuk), "pembelian", a.p_id, `Pembelian ${g.nomor}`);
    if (Number(it.harga) > 0) await ubah(k, "bahan", "id = ?", [it.bahan_id], { harga_beli: it.harga, harga_pokok: it.pokok });
  }
  const total = (await satu(k, "SELECT CAST(COALESCE(SUM(ROUND(qty * harga)), 0) AS CHAR) t FROM item_pembelian WHERE pembelian_id = ?", [a.p_id]))!.t;
  await ubah(k, "pembelian", "id = ?", [a.p_id], { status: "diterima", diterima_at: jamKini(), total });
  return null;
}

/** izinkan_diskon(p_outlet, p_persen) */
export async function izinkanDiskon(k: Konteks, a: { p_outlet: string | null; p_persen: number | null }) {
  if (!((a.p_outlet != null && (await peranDiOutlet(k, a.p_outlet, ["spv"]))) || (await punyaPeran(k, ["owner", "admin_pusat"])))) throw new GalatRpc("Hanya SPV/Owner yang bisa menyetujui");
  const p = a.p_persen == null ? 100 : Math.max(Math.min(a.p_persen, 100), 0); // least/greatest mengabaikan NULL
  return (await sisip(k, "otorisasi", { outlet_id: a.p_outlet, jenis: "diskon", nilai: p })).id;
}

/** daftar_barang_aksi(p) */
export async function daftarBarangAksi(k: Konteks, a: { p: unknown }) {
  const p = (objek(a.p) ? a.p : {}) as Json;
  const aksi = teks(p.aksi);
  const vidT = teks(p.id);
  const vid = vidT === "" ? null : uuidPg(vidT);
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "finance", "hrd"]))) throw new GalatRpc("Tidak berwenang mengubah daftar barang");
  let b: Json | undefined;
  if (aksi != null && aksi !== "tambah") {
    b = await satu(k, "SELECT * FROM bahan WHERE id = ? AND mode = 'asli' FOR UPDATE", [vid]);
    if (!b) throw new GalatRpc("Barang tidak ditemukan");
  }
  const kosong = (x: unknown) => trimPg(teks(x) ?? "") === "";
  const nullif = (x: unknown) => { const s = teks(x); return s === "" ? null : s; };
  if (aksi === "tambah") {
    if (kosong(p.nama)) throw new GalatRpc("Isi nama barang");
    if (kosong(p.satuan)) throw new GalatRpc("Isi satuan");
    const nama = trimPg(teks(p.nama)!), sat = trimPg(teks(p.satuan)!);
    if (await satu(k, "SELECT 1 FROM bahan WHERE BINARY LOWER(nama) = BINARY LOWER(?) AND deleted_at IS NULL AND mode = 'asli'", [nama])) throw new GalatRpc("Barang dengan nama itu sudah ada");
    const baru = (await sisip(k, "bahan", { nama, satuan_beli: sat, satuan_pakai: sat, konversi: 1, kategori: nullif(p.kategori) ?? "Lainnya",
      urutan: intPg(p.urutan) ?? 99, kelompok: nullif(p.kelompok) ?? "bahan_baku", stok_min: numPg(p.stok_min) ?? 0 })).id as string;
    const oids = p.outlet_ids ?? [];
    if (!Array.isArray(oids)) throw new GalatRpc(objek(oids) ? "cannot extract elements from an object" : "cannot extract elements from a scalar");
    for (const x of oids) {
      const o = uuidPg(x);
      if (await bolehOutlet(k, o)) await sisip(k, "stok", { mode: "asli", outlet_id: o, bahan_id: baru, jumlah: 0 });
    }
    await catatLog(k, "tambah_barang", "bahan", baru, null, a.p ?? null);
    return { ok: "Barang ditambahkan.", id: baru };
  }
  if (aksi === "ubah") {
    if (kosong(p.nama)) throw new GalatRpc("Isi nama barang");
    const urutan = intPg(p.urutan), stokMin = numPg(p.stok_min);
    await ubah(k, "bahan", "id = ?", [vid], (x) => ({ nama: trimPg(teks(p.nama)!), kategori: nullif(p.kategori) ?? x.kategori, kelompok: nullif(p.kelompok) ?? x.kelompok,
      urutan: urutan ?? x.urutan, stok_min: stokMin ?? x.stok_min }));
    await catatLog(k, "ubah_barang", "bahan", vid!, keJsonPg("bahan", b!), a.p ?? null);
    return { ok: "Barang diperbarui." };
  }
  if (aksi === "ubah_satuan") {
    const f = numPg(p.faktor);
    if (kosong(p.satuan)) throw new GalatRpc("Isi satuan baru");
    if (f == null || Number(f) <= 0) throw new GalatRpc("Isi angka konversi lebih dari 0");
    const sat = trimPg(teks(p.satuan)!);
    const n = (await satu(k, `SELECT BINARY satuan_beli = BINARY satuan_pakai sama, CAST(ROUND(konversi / CAST(? AS DECIMAL(38,12)), 3) AS CHAR) konversi,
      CAST(ROUND(stok_min / CAST(? AS DECIMAL(38,12)), 3) AS CHAR) stok_min, CAST(ROUND(harga_pokok * CAST(? AS DECIMAL(38,12)), 4) AS CHAR) harga_pokok FROM bahan WHERE id = ?`, [f, f, f, vid]))!;
    const sama = Number(n.sama) === 1;
    await ubah(k, "bahan", "id = ?", [vid], (x) => ({ satuan_pakai: sat, satuan_beli: sama ? sat : x.satuan_beli, konversi: sama ? 1 : n.konversi, stok_min: n.stok_min, harga_pokok: n.harga_pokok }));
    if (Number(f) !== 1) {
      const baruStok = new Map((await q(k, "SELECT id, CAST(ROUND(jumlah / CAST(? AS DECIMAL(38,12)), 3) AS CHAR) j FROM stok WHERE bahan_id = ?", [f, vid])).map((r) => [String(r.id), r.j]));
      const kini = jamKini();
      await ubah(k, "stok", "bahan_id = ?", [vid], (x) => ({ jumlah: baruStok.get(String(x.id)), updated_at: kini }));
      const baruResep = new Map((await q(k, "SELECT id, CAST(ROUND(takaran / CAST(? AS DECIMAL(38,12)), 3) AS CHAR) t FROM resep WHERE bahan_id = ? AND deleted_at IS NULL", [f, vid])).map((r) => [String(r.id), r.t]));
      await ubah(k, "resep", "bahan_id = ? AND deleted_at IS NULL", [vid], (x) => ({ takaran: baruResep.get(String(x.id)), satuan_tampil: null }));
    }
    const bj = keJsonPg("bahan", b!);
    await catatLog(k, "ubah_satuan_bahan", "bahan", vid!, { satuan_pakai: bj.satuan_pakai, konversi: bj.konversi, stok_min: bj.stok_min, harga_pokok: bj.harga_pokok }, { satuan_baru: sat, faktor: Number(f) });
    return { ok: "Satuan diubah." };
  }
  if (aksi === "hapus") {
    const dipakai = !!(await satu(k, "SELECT 1 FROM resep WHERE bahan_id = ? AND deleted_at IS NULL LIMIT 1", [vid]))
      || !!(await satu(k, "SELECT 1 FROM stok WHERE bahan_id = ? AND jumlah <> 0 LIMIT 1", [vid]))
      || !!(await satu(k, "SELECT 1 FROM mutasi_stok WHERE bahan_id = ? LIMIT 1", [vid]));
    await ubah(k, "bahan", "id = ?", [vid], { deleted_at: jamKini() });
    if (!dipakai) await hapus(k, "stok", "bahan_id = ? AND jumlah = 0", [vid]);
    await catatLog(k, dipakai ? "arsip_barang" : "hapus_barang", "bahan", vid!, keJsonPg("bahan", b!), null);
    return { ok: dipakai ? "Barang diarsipkan (riwayat tetap tersimpan)." : "Barang dihapus." };
  }
  if (aksi === "pulihkan") {
    await ubah(k, "bahan", "id = ?", [vid], { deleted_at: null });
    await catatLog(k, "pulihkan_barang", "bahan", vid!, null, null);
    return { ok: "Barang dipulihkan." };
  }
  if (aksi === "tambah_outlet") {
    const o = uuidPg(p.outlet_id);
    if (!(await bolehOutlet(k, o))) throw new GalatRpc("Tidak berwenang untuk outlet ini");
    if (!(await satu(k, "SELECT 1 FROM stok WHERE outlet_id = ? AND bahan_id = ? AND mode = 'asli'", [o, vid]))) await sisip(k, "stok", { mode: "asli", outlet_id: o, bahan_id: vid, jumlah: 0 });
    return { ok: "Barang ditambahkan ke outlet." };
  }
  throw new GalatRpc("Aksi tidak dikenal");
}

// ---- simulasi QRIS Outlet Demo (qris_demo_internal) ----
const OUTLET_DEMO = "dc2f5309-5f4a-4bed-9cb8-3f93c8e2d146";
const KANAL = ["langsung", "gofood", "grabfood", "shopeefood", "tiktok", "ruma_app", "tumbler"];
const OJOL = ["gofood", "grabfood", "shopeefood", "tiktok"];
async function bolehDemo(k: Konteks, o: string | null) {
  return o === OUTLET_DEMO && k.uid != null && !!(await satu(k, `SELECT 1 FROM pengguna u JOIN penugasan p ON p.pengguna_id = u.id WHERE u.id = ? AND u.status = 'aktif'
    AND (p.peran IN ('owner','admin_pusat') OR (p.outlet_id = ? AND p.peran IN ('tablet','kasir','barista','spv','hrd','admin_gudang'))) LIMIT 1`, [k.uid, o]));
}
const TABEL_DEMO = "qris_demo_internal__pesanan";
const kedaluwarsa = (r: Json) => r.status === "pending" && new Date(`${String(r.expires_at).replace(" ", "T")}Z`).getTime() <= Date.now();
const statusDemo = (r: Json) => (kedaluwarsa(r) ? "expired" : r.status);

/** qris_demo_pos(a, o, p) */
export async function qrisDemoPos(k: Konteks, a: { a: string | null; o: string | null; p?: unknown }) {
  const p = a.p === undefined ? {} : a.p, pj = (objek(p) ? p : {}) as Json;
  if (!(await bolehDemo(k, a.o))) throw new GalatRpc("Simulasi hanya untuk akun Outlet Demo");
  if (a.a === "history") {
    const rows = await q(k, `SELECT * FROM ${TABEL_DEMO} WHERE outlet_id = ? ORDER BY created_at DESC LIMIT 50`, [a.o]);
    if (!rows.length) return [];
    return rows.map((x) => { const j = keJsonPg(TABEL_DEMO, x); const kanal = teks(objek(j.checkout) ? j.checkout.kanal : null); delete j.token; delete j.checkout; return { ...j, kanal }; });
  }
  let r: Json | undefined;
  if (a.a === "status" || a.a === "cancel") {
    r = await satu(k, `SELECT * FROM ${TABEL_DEMO} WHERE id = ? AND outlet_id = ? FOR UPDATE`, [uuidPg(pj.id), a.o]);
    if (!r) throw new GalatRpc("Simulasi tidak ditemukan");
    if (a.a === "cancel" && r.status === "pending") r = (await ubah(k, TABEL_DEMO, "id = ?", [r.id], { status: "cancelled" }))[0];
  } else {
    if (a.a == null || a.a !== "create") throw new GalatRpc("Aksi tidak valid");
    if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND qris_mode = 'dinamis' AND deleted_at IS NULL", [a.o]))) throw new GalatRpc("Aktifkan QRIS Dinamis di Outlet Demo dahulu");
    if (Buffer.byteLength(jsonbTeks(p)) > 16000 || (teks(pj.metode) ?? "") !== "qris" || (objek(p) && "pembayaran" in p) || ((teks(pj.draft_id) ?? "") !== ""))
      throw new GalatRpc("Simulasi memakai QRIS penuh tanpa split/draft");
    const cid = uuidPg(pj.client_id);
    await kunci(k, `qris-demo:${teks(pj.client_id) ?? ""}`);
    r = await satu(k, `SELECT * FROM ${TABEL_DEMO} WHERE client_id = ? FOR UPDATE`, [cid]);
    if (r) {
      if (!samaJsonb(jsonCol(r.checkout), p) || r.outlet_id !== a.o) throw new GalatRpc("ID percobaan sudah dipakai keranjang lain");
    } else {
      const items = pj.items;
      if (!Array.isArray(items) || items.length < 1 || items.length > 100) throw new GalatRpc("Keranjang tidak valid");
      const kanal = teks(pj.kanal) ?? "";
      if (!KANAL.includes(kanal)) throw new GalatRpc("Kanal tidak valid");
      let sub = 0; const ls: Json[] = [];
      for (const itx of items) {
        const it = (objek(itx) ? itx : {}) as Json;
        const m = await satu(k, "SELECT * FROM menu WHERE id = ? AND aktif AND mode = 'asli' AND deleted_at IS NULL", [uuidPg(it.menu_id)]);
        const qty = intPg(it.qty);
        if (!m || qty == null || qty < 1 || qty > 100) throw new GalatRpc("Menu/jumlah tidak valid");
        let price = Number(OJOL.includes(kanal) ? m.harga_ojol : m.harga_langsung), nm = String(m.nama);
        const ids: string[] = [];
        const vids = it.varian_ids ?? [];
        if (!Array.isArray(vids)) throw new GalatRpc(objek(vids) ? "cannot extract elements from an object" : "cannot extract elements from a scalar");
        for (const vx of vids) {
          const vid = teks(vx)!;
          if (ids.includes(vid)) throw new GalatRpc("Varian duplikat");
          ids.push(vid);
          const v = await satu(k, "SELECT * FROM varian WHERE id = ? AND menu_id = ? AND mode = 'asli' AND deleted_at IS NULL", [uuidPg(vid), m.id]);
          if (!v) throw new GalatRpc("Varian tidak sesuai");
          price += Number(v.tambahan_harga); nm = `${nm} · ${v.nama}`;
        }
        if (price < 0) throw new GalatRpc("Harga tidak valid");
        sub += price * qty;
        ls.push({ key: String(ls.length), nama: nm, qty, total: price * qty });
      }
      const disc = intPg(pj.diskon, "bigint") ?? 0;
      if (disc < 0 || disc >= sub) throw new GalatRpc("Diskon/total tidak valid");
      const token = randomBytes(32).toString("hex");
      const exp = new Date(Date.now() + 600000).toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
      r = await sisip(k, TABEL_DEMO, { client_id: cid, outlet_id: a.o, pembuat: k.uid, token, checkout: p, lines: ls, subtotal: sub, diskon: disc, total: sub - disc, expires_at: exp });
      r = await satu(k, `SELECT * FROM ${TABEL_DEMO} WHERE id = ?`, [r.id]);
    }
  }
  const j = keJsonPg(TABEL_DEMO, r!);
  const kanal = teks(objek(j.checkout) ? j.checkout.kanal : null);
  delete j.pembuat; delete j.checkout;
  return { ...j, kembalian: 0, simulasi: true, kanal, status: statusDemo(r!) };
}

/** qris_demo_publik(t, bayar) */
export async function qrisDemoPublik(k: Konteks, a: { t: string | null; bayar?: boolean | null }) {
  if (a.t == null || !/^[a-f0-9]{64}$/.test(a.t)) throw new GalatRpc("Tautan simulasi tidak valid");
  let r = await satu(k, `SELECT * FROM ${TABEL_DEMO} WHERE BINARY token = ? FOR UPDATE`, [a.t]);
  if (!r) throw new GalatRpc("Tautan simulasi tidak ditemukan");
  if (a.bayar && r.status === "pending") {
    if (kedaluwarsa(r)) throw new GalatRpc("QR simulasi kedaluwarsa");
    if (!(await satu(k, "SELECT 1 FROM outlet WHERE id = ? AND qris_mode = 'dinamis' AND deleted_at IS NULL", [r.outlet_id]))) throw new GalatRpc("Simulasi dinonaktifkan");
    r = (await ubah(k, TABEL_DEMO, "id = ?", [r.id], { status: "paid", paid_at: jamKini() }))[0] as typeof r;
  }
  const j = keJsonPg(TABEL_DEMO, r!);
  return { nomor: j.nomor, total: j.total, expires_at: j.expires_at, status: statusDemo(r!) };
}

/** hapus_langganan_mati(p_secret, p_endpoints) — rahasia 'push_secret' di rahasia_app (pengganti Vault). */
export async function hapusLanggananMati(k: Konteks, a: { p_secret: string | null; p_endpoints: string[] | null }) {
  const { bacaRahasiaNama } = await import("../rahasia");
  const rahasia = await bacaRahasiaNama(k.c, "push_secret");
  // Beda sengaja: PG menerima p_secret NULL bila rahasia belum ada (IS DISTINCT FROM). Di sini rahasia kosong selalu ditolak.
  if (rahasia == null || a.p_secret !== rahasia) throw new GalatRpc("ditolak");
  if (a.p_endpoints?.length) await k.c.query("DELETE FROM push_langganan WHERE endpoint IN (?)", [a.p_endpoints]);
  return null;
}
