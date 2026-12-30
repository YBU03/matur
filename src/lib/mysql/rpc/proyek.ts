// M2 batch H: pembayaran nota belanja proyek (catat & koreksi), idempoten per ID pembayaran.
// Catatan: trigger status_rab_dari_realisasi hanya bereaksi pada perubahan batal_at/proyek_id nota → tidak tersentuh di sini.
import { GalatRpc, keUtcMikro, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { panjang, trimPg } from "./pengguna";
import { sisip, ubah } from "./tulis";

type Json = Record<string, unknown>;
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const bigintPg = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type bigint: "${s}"`); return Number(s); };
const tanggalPg = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(s.trim())) throw new GalatRpc(`invalid input syntax for type date: "${s}"`); return s.trim(); };
const potong = (s: string, n: number) => [...s].slice(0, n).join("");
const adminProyek = (k: Konteks) => punyaPeran(k, ["owner", "admin_pusat"]);

async function notaAktif(k: Konteks, belanja: string) {
  const b = await satu(k, "SELECT * FROM belanja_proyek WHERE id = ? FOR UPDATE", [belanja]);
  if (!b || b.batal_at != null || !(await satu(k, "SELECT 1 FROM proyek WHERE id = ? AND deleted_at IS NULL", [b.proyek_id]))) throw new GalatRpc("Nota tidak tersedia");
  return b;
}
const namaAktif = async (k: Konteks) => (await satu(k, "SELECT nama FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid]))?.nama as string | undefined;

/** bayar_belanja_proyek(p_id, p_belanja, p_versi, p_data) */
export async function bayarBelanjaProyek(k: Konteks, a: { p_id: string; p_belanja: string; p_versi: string | null; p_data: Json | null }) {
  const d = a.p_data ?? {};
  if (!k.uid || !(await adminProyek(k))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  const b = await notaAktif(k, a.p_belanja);
  if (await satu(k, "SELECT 1 FROM belanja_proyek_bayar WHERE id = ? AND batal_at IS NOT NULL", [a.p_id])) throw new GalatRpc("Pembayaran sudah dikoreksi. Buat catatan pembayaran baru");
  const tanggal = tanggalPg(d.tanggal), jumlah = bigintPg(d.jumlah), sumber = teks(d.sumber), metode = teks(d.metode), catatan = teks(d.catatan);
  // Retry dengan ID pembayaran yang sama tidak menggandakan pembayaran.
  const lama = await satu(k, "SELECT * FROM belanja_proyek_bayar WHERE id = ? AND belanja_id = ? AND dibuat_oleh = ?", [a.p_id, a.p_belanja, k.uid]);
  if (lama && String(lama.tanggal) === tanggal && Number(lama.jumlah) === jumlah && lama.sumber === sumber && lama.metode === metode && (lama.catatan ?? "") === (catatan ?? "")) return null;
  if (String(b.updated_at) !== keUtcMikro(a.p_versi)) throw new GalatRpc("Nota sudah berubah. Muat ulang sebelum mencatat pembayaran");
  if (jumlah == null || jumlah <= 0 || jumlah > 1e12 || tanggal == null) throw new GalatRpc("Tanggal dan nominal pembayaran wajib diisi");
  if (tanggal < String(b.tanggal)) throw new GalatRpc("Tanggal pembayaran tidak boleh sebelum tanggal nota");
  const terbayar = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) n FROM belanja_proyek_bayar WHERE belanja_id = ? AND batal_at IS NULL", [a.p_belanja]))!.n);
  if (terbayar + jumlah > Number(b.total)) throw new GalatRpc("Pembayaran melebihi sisa tagihan");
  const nama = await namaAktif(k);
  if (nama == null) throw new GalatRpc("Akun tidak aktif");
  const cat = catatan == null ? null : potong(catatan, 1000);
  await sisip(k, "belanja_proyek_bayar", { id: a.p_id, belanja_id: a.p_belanja, tanggal, jumlah, sumber, metode, catatan: cat === "" ? null : cat, dibuat_oleh: k.uid, nama_pencatat: nama });
  await ubah(k, "belanja_proyek", "id = ?", [a.p_belanja], { updated_at: new Date() });
  return null;
}

/** koreksi_bayar_belanja_proyek(p_id, p_belanja, p_versi, p_alasan) — p_id null = batalkan semua pembayaran aktif. */
export async function koreksiBayarBelanjaProyek(k: Konteks, a: { p_id: string | null; p_belanja: string; p_versi: string | null; p_alasan: string | null }) {
  if (!k.uid || !(await adminProyek(k))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  const nama = await namaAktif(k);
  if (nama == null) throw new GalatRpc("Akun tidak aktif");
  if (panjang(trimPg(a.p_alasan)) < 5) throw new GalatRpc("Isi alasan koreksi minimal 5 karakter");
  const b = await notaAktif(k, a.p_belanja);
  const alasan = potong(trimPg(a.p_alasan), 1000);
  const batal = { batal_at: new Date(), alasan_batal: alasan, dibatalkan_oleh: k.uid, nama_pembatal: nama };
  if (a.p_id == null) {
    if (!(await satu(k, "SELECT 1 FROM belanja_proyek_bayar WHERE belanja_id = ? AND batal_at IS NULL", [a.p_belanja]))) {
      if (await satu(k, "SELECT 1 FROM belanja_proyek_bayar WHERE belanja_id = ? AND dibatalkan_oleh = ? AND alasan_batal = ?", [a.p_belanja, k.uid, alasan])) return null;
      throw new GalatRpc("Nota sudah belum dibayar");
    }
    if (String(b.updated_at) !== keUtcMikro(a.p_versi)) throw new GalatRpc("Nota sudah berubah. Muat ulang sebelum mengoreksi");
    await ubah(k, "belanja_proyek_bayar", "belanja_id = ? AND batal_at IS NULL", [a.p_belanja], batal);
    await ubah(k, "belanja_proyek", "id = ?", [a.p_belanja], { updated_at: new Date() });
    return null;
  }
  const x = await satu(k, "SELECT * FROM belanja_proyek_bayar WHERE id = ? AND belanja_id = ? FOR UPDATE", [a.p_id, a.p_belanja]);
  if (!x) throw new GalatRpc("Pembayaran tidak ditemukan pada nota ini");
  if (x.batal_at != null) {
    if (x.dibatalkan_oleh === k.uid && x.alasan_batal === alasan) return null;
    throw new GalatRpc("Pembayaran sudah dikoreksi");
  }
  if (String(b.updated_at) !== keUtcMikro(a.p_versi)) throw new GalatRpc("Nota sudah berubah. Muat ulang sebelum mengoreksi");
  await ubah(k, "belanja_proyek_bayar", "id = ?", [a.p_id], batal);
  await ubah(k, "belanja_proyek", "id = ?", [a.p_belanja], { updated_at: new Date() });
  return null;
}
