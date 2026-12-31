// M2 batch C: port RPC siklus transaksi — void, hapus (tempat sampah), pulihkan, koreksi kanal/metode, data void.
// Trigger AFTER UPDATE transaksi/pembayaran (batal verifikasi harian, lepas kuota promo) dijalankan lewat lapisan tulis.
import { aman, GalatRpc, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog, peranDiOutlet, urutNama } from "./umum";
import { geserStok } from "./pos-checkout";
import { panjang, trimPg } from "./pengguna";
import { ubah } from "./tulis";

type Json = Record<string, unknown>;
const negasi = (j: string) => (j.startsWith("-") ? j.slice(1) : `-${j}`);
export const KANAL = ["langsung", "gofood", "grabfood", "shopeefood", "tiktok", "ruma_app", "tumbler"];
export const METODE = ["tunai", "qris", "debit", "transfer", "grabfood", "shopeepay", "gofood", "shopeefood", "tiktok", "ruma_app"];
export const enumPg = (v: string | null, nama: string, daftar: string[]) => {
  if (v != null && !daftar.includes(v)) throw new GalatRpc(`invalid input value for enum ${nama}: "${v}"`);
  return v;
};

/** koreksi_internal.geser_kas(sesi, delta) — hanya kas yang sudah ditutup. (MySQL: SET dievaluasi berurutan.) */
async function geserKas(k: Konteks, sesi: string | null, delta: number) {
  if (!sesi || delta === 0) return;
  await k.c.query(`UPDATE sesi_kas SET seharusnya = COALESCE(seharusnya, 0) + ?, kas_seharusnya = COALESCE(kas_seharusnya, 0) + ?,
    selisih = COALESCE(setoran, 0) - seharusnya WHERE id = ? AND ditutup_at IS NOT NULL`, [delta, delta, sesi]);
}

/** Jumlah mutasi stok per bahan untuk transaksi (teks desimal agar presisi utuh). */
const mutasiPer = (k: Konteks, t: string, jenis: string[], bukanNol: boolean) =>
  q(k, `SELECT bahan_id, CAST(SUM(jumlah) AS CHAR) jml FROM mutasi_stok WHERE ref_id = ? AND jenis IN (?) GROUP BY bahan_id ${bukanNol ? "HAVING SUM(jumlah) <> 0" : ""}`, [t, jenis]);
const tunaiTransaksi = async (k: Konteks, t: string) => Number((await satu(k, "SELECT COALESCE(SUM(nominal), 0) n FROM pembayaran WHERE transaksi_id = ? AND metode = 'tunai'", [t]))!.n);

/** void_transaksi(p_id, p_alasan) — SPV selama shift buka, atau Owner/Admin Pusat. */
export async function voidTransaksi(k: Konteks, a: { p_id: string; p_alasan: string | null }) {
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!t) throw new GalatRpc("Transaksi tidak ditemukan");
  if (t.status !== "lunas") throw new GalatRpc("Transaksi sudah dibatalkan");
  if (trimPg(a.p_alasan) === "") throw new GalatRpc("Alasan pembatalan wajib diisi");
  const s = await satu(k, "SELECT ditutup_at IS NULL buka FROM sesi_kas WHERE id = ?", [t.sesi_kas_id]);
  const buka = s != null && Number(s.buka) === 1;
  if (!((await punyaPeran(k, ["owner", "admin_pusat"])) || ((await peranDiOutlet(k, t.outlet_id as string, ["spv"])) && buka)))
    throw new GalatRpc("Void hanya oleh SPV selama shift masih buka (atau Owner)");
  await ubah(k, "transaksi", "id = ?", [a.p_id], { status: "void", void_oleh: k.uid, void_alasan: trimPg(a.p_alasan), void_at: new Date() });
  for (const r of await mutasiPer(k, a.p_id, ["pemakaian"], false))
    await geserStok(k, t.mode as string, t.outlet_id as string, r.bahan_id as string, negasi(String(r.jml)), "void", a.p_id, `Void POS #${t.nomor}`);
  return null;
}

/** hapus_transaksi(p_id, p_alasan) — pindah ke tempat sampah; stok & kas shift yang sudah ditutup dikembalikan. */
export async function hapusTransaksi(k: Konteks, a: { p_id: string; p_alasan: string | null }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  if (panjang(trimPg(a.p_alasan)) < 3) throw new GalatRpc("Alasan hapus wajib diisi");
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!t || t.status === "dihapus") throw new GalatRpc("Transaksi tidak ditemukan atau sudah di tempat sampah");
  if (t.status === "lunas") {
    for (const r of await mutasiPer(k, t.id as string, ["pemakaian", "void", "koreksi"], true))
      await geserStok(k, t.mode as string, t.outlet_id as string, r.bahan_id as string, negasi(String(r.jml)), "void", t.id as string, `Hapus transaksi #${t.nomor}`);
    await geserKas(k, t.sesi_kas_id as string, -(await tunaiTransaksi(k, t.id as string)));
  }
  await ubah(k, "transaksi", "id = ?", [t.id], { status_sebelum: t.status, status: "dihapus", dihapus_at: new Date(), dihapus_oleh: k.uid, dihapus_alasan: trimPg(a.p_alasan) });
  await catatLog(k, "hapus_transaksi", "transaksi", String(t.id), null, { alasan: trimPg(a.p_alasan), nomor: Number(t.nomor), total: Number(t.total), status_sebelum: t.status });
  return { ok: `Transaksi #${t.nomor} dipindah ke tempat sampah.` };
}

/** pulihkan_transaksi(p_id) */
export async function pulihkanTransaksi(k: Konteks, a: { p_id: string }) {
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!t || t.status !== "dihapus") throw new GalatRpc("Transaksi tidak ada di tempat sampah");
  const sebelum = (t.status_sebelum as string | null) ?? "lunas";
  if (sebelum === "lunas") {
    for (const r of await mutasiPer(k, t.id as string, ["pemakaian"], true))
      await geserStok(k, t.mode as string, t.outlet_id as string, r.bahan_id as string, String(r.jml), "koreksi", t.id as string, `Pulihkan transaksi #${t.nomor}`);
    await geserKas(k, t.sesi_kas_id as string, await tunaiTransaksi(k, t.id as string));
  }
  await ubah(k, "transaksi", "id = ?", [t.id], { status: sebelum, status_sebelum: null, dihapus_at: null, dihapus_oleh: null, dihapus_alasan: null });
  await catatLog(k, "pulihkan_transaksi", "transaksi", String(t.id), null, { nomor: Number(t.nomor) });
  return { ok: `Transaksi #${t.nomor} dipulihkan.` };
}

/** koreksi_transaksi(p_id, p_kanal, p_metode, p_alasan) — ganti kanal dan/atau metode bayar tunggal. */
export async function koreksiTransaksi(k: Konteks, a: { p_id: string; p_kanal: string | null; p_metode: string | null; p_alasan: string | null }) {
  const kanal = enumPg(a.p_kanal, "kanal_jual", KANAL), metode = enumPg(a.p_metode, "metode_bayar", METODE);
  if (!(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Hanya Owner/Admin Pusat/Finance");
  if (panjang(trimPg(a.p_alasan)) < 3) throw new GalatRpc("Alasan koreksi wajib diisi");
  const t = await satu(k, "SELECT * FROM transaksi WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!t || t.status !== "lunas") throw new GalatRpc("Hanya transaksi lunas yang bisa dikoreksi");
  let b: Json | undefined;
  if (metode != null) {
    const n = Number((await satu(k, "SELECT COUNT(*) n FROM pembayaran WHERE transaksi_id = ?", [t.id]))!.n);
    if (n !== 1) throw new GalatRpc("Metode bayar hanya bisa diubah untuk transaksi dengan satu pembayaran");
    b = await satu(k, "SELECT * FROM pembayaran WHERE transaksi_id = ?", [t.id]);
    if (b!.metode !== metode) {
      const delta = b!.metode === "tunai" ? -Number(b!.nominal) : metode === "tunai" ? Number(b!.nominal) : 0;
      await ubah(k, "pembayaran", "id = ?", [b!.id], { metode, diterima: metode === "tunai" ? (b!.diterima ?? b!.nominal) : null });
      await geserKas(k, t.sesi_kas_id as string, delta);
    }
  }
  if (kanal != null && kanal !== t.kanal) await ubah(k, "transaksi", "id = ?", [t.id], { kanal });
  await catatLog(k, "koreksi_transaksi", "transaksi", String(t.id), { kanal: t.kanal, metode: b?.metode ?? null },
    { kanal: kanal ?? t.kanal, metode: metode ?? b?.metode ?? null, alasan: trimPg(a.p_alasan) });
  return { ok: `Transaksi #${t.nomor} dikoreksi.` };
}

const PERAN_DATA_VOID = ["owner", "admin_pusat", "finance", "hrd", "admin_gudang", "manajer_area", "spv", "kasir", "barista", "tablet"];
/** data_void(p_outlet, p_dari, p_sampai, p_id) — laporan void per orang. SECURITY INVOKER: tunduk RLS. */
export async function dataVoid(k: Konteks, a: { p_outlet: string | null; p_dari: string | null; p_sampai: string | null; p_id: string | null }) {
  if (!k.uid || !(await punyaPeran(k, PERAN_DATA_VOID))) throw new GalatRpc("Tidak diizinkan");
  const hari = (s: string) => Date.parse(`${s}T00:00:00Z`) / 864e5;
  if (a.p_dari == null || a.p_sampai == null || a.p_sampai < a.p_dari || hari(a.p_sampai) - hari(a.p_dari) > 366) throw new GalatRpc("Rentang tanggal maksimal 367 hari");
  const wib = (tgl: string, tambah: number) => new Date(Date.parse(`${tgl}T00:00:00+07:00`) + tambah * 864e5).toISOString().replace("T", " ").replace("Z", "");
  const rows = await q(k, `SELECT t.id, t.nomor, t.outlet_id, o.nama outlet, t.created_at, t.void_at, t.total, t.subtotal, t.diskon,
      COALESCE(NULLIF(t.void_nama, ''), g.nama, 'Tidak dicatat') pelaku, COALESCE(NULLIF(t.void_kategori, ''), 'Tidak dicatat') kategori, t.void_alasan alasan
    FROM ${aman("transaksi")} t JOIN ${aman("outlet")} o ON o.id = t.outlet_id LEFT JOIN ${aman("pengguna")} g ON g.id = t.void_oleh
    WHERE t.mode = 'asli' AND t.status = 'void' AND (? IS NULL OR t.outlet_id = ?)
      AND ((? IS NOT NULL AND t.id = ?) OR (? IS NULL AND t.void_at >= ? AND t.void_at < ?))
    ORDER BY t.void_at IS NULL, t.void_at DESC, t.id`, [a.p_outlet, a.p_outlet, a.p_id, a.p_id, a.p_id, wib(a.p_dari, 0), wib(a.p_sampai, 1)]);
  const out: Json[] = [];
  for (const r of rows) {
    const items = await q(k, `SELECT i.id, i.nama, i.qty, i.harga FROM ${aman("item_transaksi")} i WHERE i.transaksi_id = ?`, [r.id]);
    items.sort((x, y) => urutNama(x.nama, y.nama) || (String(x.id) < String(y.id) ? -1 : 1));
    out.push({ id: r.id, nomor: Number(r.nomor), outlet_id: r.outlet_id, outlet: r.outlet, created_at: r.created_at, void_at: r.void_at, total: Number(r.total), subtotal: Number(r.subtotal), diskon: Number(r.diskon),
      pelaku: r.pelaku, kategori: r.kategori, alasan: r.alasan ?? null, items: items.map((i) => ({ nama: i.nama, qty: Number(i.qty), harga: Number(i.harga) })) });
  }
  return out;
}
