// M2 batch I: POS tim — void langsung dari tablet (tanpa PIN), simpan/batal draft pesanan.
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { bolehOutlet } from "./izin";
import { catatLog, peranDiOutlet } from "./umum";
import { geserStok } from "./pos-checkout";
import { perangkatTim } from "./pos-akses";
import { statusPosTim } from "./pos-shift";
import { panjang, trimPg } from "./pengguna";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const negasi = (j: string) => (j.startsWith("-") ? j.slice(1) : `-${j}`);
/** to_char(n, 'FM999G999G999') — lebih dari 9 digit menjadi tanda pagar seperti PostgreSQL. */
const rupiah = (n: number) => (Math.abs(n) >= 1e9 ? "###,###,###" : (n < 0 ? "-" : "") + Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","));

/** void_pos_langsung(p_outlet, p_device, p_transaksi, p_kategori, p_catatan, p_nama) */
export async function voidPosLangsung(k: Konteks, a: { p_outlet: string; p_device: string | null; p_transaksi: string; p_kategori: string | null; p_catatan: string | null; p_nama: string | null }) {
  const kat = trimPg(a.p_kategori), cat = trimPg(a.p_catatan), nm = trimPg(a.p_nama);
  if (!(await bolehOutlet(k, a.p_outlet))) throw new GalatRpc("Tidak diizinkan");
  if (!(await perangkatTim(k, a.p_outlet, a.p_device))) throw new GalatRpc("Gunakan tablet outlet yang disetujui");
  const o = await satu(k, "SELECT * FROM outlet WHERE id = ?", [a.p_outlet]);
  if (Number(o?.void_wajib_pin ?? 0) === 1) throw new GalatRpc("Outlet ini mewajibkan PIN SPV untuk void");
  if (kat === "" || panjang(kat) > 40) throw new GalatRpc("Pilih alasan pembatalan");
  if (panjang(cat) < 3 || panjang(cat) > 300) throw new GalatRpc("Catatan pembatalan wajib diisi (min. 3 huruf)");
  if (panjang(nm) < 2 || panjang(nm) > 60) throw new GalatRpc("Isi nama yang membatalkan");
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? AND outlet_id = ? AND status = 'lunas' FOR UPDATE", [a.p_transaksi, a.p_outlet]);
  if (!t) throw new GalatRpc("Transaksi tidak ditemukan atau sudah dibatalkan");
  if (!(await satu(k, "SELECT 1 FROM sesi_kas WHERE id = ? AND ditutup_at IS NULL", [t.sesi_kas_id]))) throw new GalatRpc("Kas shift transaksi ini sudah ditutup, void tidak bisa dari POS");
  await ubah(k, "transaksi", "id = ?", [t.id], { status: "void", void_oleh: k.uid, void_nama: nm, void_kategori: kat, void_alasan: `${kat}: ${cat}`, void_at: new Date() });
  for (const r of await q(k, "SELECT bahan_id, CAST(SUM(jumlah) AS CHAR) jml FROM mutasi_stok WHERE ref_id = ? AND jenis = 'pemakaian' GROUP BY bahan_id", [t.id]))
    await geserStok(k, t.mode as string, t.outlet_id as string, r.bahan_id as string, negasi(String(r.jml)), "void", t.id as string, `Void POS oleh ${nm}`);
  await catatLog(k, "void_pos", "transaksi", String(t.id), null, { kategori: kat, catatan: cat, nama: nm, total: Number(t.total), nomor: Number(t.nomor) });
  // info (bukan persetujuan) ke SPV outlet, HRD, Owner, Admin Pusat
  const penerima = await q(k, `SELECT DISTINCT pe.pengguna_id FROM penugasan pe JOIN pengguna g ON g.id = pe.pengguna_id AND g.status = 'aktif'
    WHERE (pe.outlet_id = ? AND pe.peran = 'spv') OR (pe.outlet_id IS NULL AND pe.peran IN ('owner', 'admin_pusat', 'hrd'))`, [a.p_outlet]);
  for (const u of penerima)
    await sisip(k, "notifikasi", { pengguna_id: u.pengguna_id, judul: `Void POS #${t.nomor} · ${o!.nama}`, isi: `Rp ${rupiah(Number(t.total))} dibatalkan oleh ${nm} · ${kat}: ${cat}`, tautan: `/void?transaksi=${t.id}` });
  return { ok: `Transaksi #${t.nomor} dibatalkan, stok dikembalikan.` };
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const uuidPg = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!UUID.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`); return s.toLowerCase(); };
const bigintPg = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type bigint: "${s}"`); return Number(s); };
const KANAL = ["langsung", "gofood", "grabfood", "shopeefood", "tiktok", "ruma_app", "tumbler"];
const kiri = (v: string | null, n: number) => (v == null ? null : [...v].slice(0, n).join(""));

/** draft_pos_tim(p) — simpan/ubah/batal draft pesanan dari tablet yang sedang terbuka. */
export async function draftPosTim(k: Konteks, a: { p: Json | null }) {
  const p = a.p ?? {};
  const sid = uuidPg(p.sesi_id), o = uuidPg(p.outlet_id);
  const st = await statusPosTim(k, { p_outlet: o as string, p_device: teks(p.device_token), p_token: teks(p.pos_token), p_perbarui: false });
  if (!st.boleh || (st.sesi as Json).id !== sid) throw new GalatRpc("POS terkunci atau sesi shift berakhir");
  if (teks(p.aksi) === "batal") {
    const id = uuidPg(p.id);
    if (!(await satu(k, "SELECT 1 FROM pesanan_draft WHERE id = ? AND outlet_id = ? AND status = 'draft'", [id, o]))) throw new GalatRpc("Draft tidak tersedia");
    // matur_internal.batal_draft
    const d = await satu(k, "SELECT * FROM pesanan_draft WHERE id = ? FOR UPDATE", [id]);
    if (!d || d.status !== "draft") throw new GalatRpc("Draft tidak ditemukan atau sudah selesai");
    if (!(await peranDiOutlet(k, d.outlet_id as string, ["kasir", "spv"]))) throw new GalatRpc("Tidak diizinkan");
    if (trimPg(teks(p.alasan)) === "") throw new GalatRpc("Alasan pembatalan wajib diisi");
    const kini = new Date();
    await ubah(k, "pesanan_draft", "id = ?", [id], { status: "dibatalkan", alasan_batal: trimPg(teks(p.alasan)), dibatalkan_oleh: k.uid, selesai_at: kini, updated_at: kini });
    return id;
  }
  const items = p.items, total = bigintPg(p.total);
  if (!Array.isArray(items) || items.length < 1 || items.length > 100 || (total ?? -1) < 0) throw new GalatRpc("Draft tidak valid");
  const kanal = teks(p.kanal);
  if (kanal != null && !KANAL.includes(kanal)) throw new GalatRpc(`invalid input value for enum kanal_jual: "${kanal}"`);
  const diskonV = bigintPg(p.diskon);
  const diskon = diskonV == null ? 0 : Math.max(diskonV, 0); // greatest(NULL, 0) = 0
  const isi = { label: kiri(teks(p.label), 60), kanal, tipe: teks(p.tipe), pelanggan: kiri(teks(p.pelanggan), 100), meja: kiri(teks(p.meja), 50), diskon, items, total, sesi_kas_id: sid };
  const idTeks = teks(p.id);
  if (idTeks != null && idTeks !== "") {
    const v = await satu(k, "SELECT id FROM pesanan_draft WHERE id = ? AND outlet_id = ? AND status = 'draft' FOR UPDATE", [uuidPg(idTeks), o]);
    if (!v) throw new GalatRpc("Draft sudah dibayar/dibatalkan");
    await ubah(k, "pesanan_draft", "id = ?", [v.id], { ...isi, updated_at: new Date(), diubah_oleh: k.uid });
    return v.id;
  }
  const baru = await sisip(k, "pesanan_draft", { outlet_id: o, ...isi });
  return baru.id;
}
