// M5b-1: progres foto pekerjaan, selesai proyek, urutan timeline, nota belanja proyek (simpan/batal/hapus).
import { GalatRpc, hariIniWib, keUtcMikro, q, satu, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { catatLog } from "./umum";
import { hapus, sisip, ubah } from "./tulis";
import { bayarBelanjaProyek, koreksiBayarBelanjaProyek } from "./proyek";
import { samaJsonb } from "./laporan-mitra";

type Json = Record<string, unknown>;
const adminProyek = (k: Konteks) => punyaPeran(k, ["owner", "admin_pusat"]);
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const kiri = (s: string, n: number) => [...s].slice(0, n).join("");
const nullif = (s: string | null) => (s === "" ? null : s);
const jamKini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);

/** periksa_progres(p_foto, p_setuju) */
export async function periksaProgres(k: Konteks, a: { p_foto: string | null; p_setuju: boolean | null }) {
  if (!(await adminProyek(k))) throw new GalatRpc("Hanya Admin Pusat");
  const f = (await ubah(k, "foto_progres", "id = ? AND status = 'menunggu'", [a.p_foto], { status: a.p_setuju == null ? null : a.p_setuju ? "disetujui" : "ditolak", diperiksa_oleh: k.uid }))[0];
  if (!f) throw new GalatRpc("Foto tidak ditemukan atau sudah diperiksa");
  if (a.p_setuju && f.progres_diajukan != null) await ubah(k, "pekerjaan", "id = ?", [f.pekerjaan_id], { progres: f.progres_diajukan });
  return null;
}

/** ajukan_progres(p_pekerjaan, p_path, p_keterangan, p_progres) */
export async function ajukanProgres(k: Konteks, a: { p_pekerjaan: string | null; p_path: string | null; p_keterangan: string | null; p_progres: number | null }) {
  const p = await satu(k, "SELECT * FROM pekerjaan WHERE id = ? AND deleted_at IS NULL", [a.p_pekerjaan]);
  const admin = await adminProyek(k);
  if (!p || !(admin || (k.uid != null && p.pic_id === k.uid))) throw new GalatRpc("Tidak diizinkan");
  const awalan = `${p.proyek_id}/${p.id}/`;
  if (a.p_path != null && !a.p_path.startsWith(awalan)) throw new GalatRpc("Lokasi file tidak valid");
  const f = await sisip(k, "foto_progres", { pekerjaan_id: p.id, path: a.p_path, keterangan: nullif(a.p_keterangan), progres_diajukan: a.p_progres, diunggah_oleh: k.uid });
  if (admin) await periksaProgres(k, { p_foto: String(f.id), p_setuju: true });
  return f.id;
}

/** selesaikan_proyek(p_id, p_selesai, p_tgl) */
export async function selesaikanProyek(k: Konteks, a: { p_id: string | null; p_selesai: boolean | null; p_tgl?: string | null }) {
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat"]))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  const pr = await satu(k, "SELECT * FROM proyek WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_id]);
  if (!pr) throw new GalatRpc("Proyek tidak ditemukan");
  const tglP = a.p_tgl ?? null, hari = hariIniWib();
  if (a.p_selesai) {
    const selesaiAt = tglP != null ? keUtcMikro(`${tglP}T00:00:00+07:00`) : jamKini();
    await ubah(k, "proyek", "id = ?", [a.p_id], (x) => ({ status: "selesai", selesai_at: selesaiAt, selesai_oleh: k.uid, target_buka: x.target_buka ?? tglP ?? hari }));
    await ubah(k, "outlet", "id = ? AND status = 'pembangunan'", [pr.outlet_id], (x) => ({ status: "operasional", tgl_mulai: x.tgl_mulai ?? tglP ?? hari }));
  } else {
    await ubah(k, "proyek", "id = ?", [a.p_id], { status: "berjalan", selesai_at: null, selesai_oleh: null });
    if (!(await satu(k, "SELECT 1 FROM transaksi WHERE outlet_id = ? AND mode = 'asli' LIMIT 1", [pr.outlet_id])))
      await ubah(k, "outlet", "id = ? AND status = 'operasional'", [pr.outlet_id], { status: "pembangunan" });
  }
  await catatLog(k, a.p_selesai ? "proyek_selesai" : "proyek_dibuka_kembali", "proyek", String(a.p_id), null, { tgl: tglP });
  return null;
}

/** simpan_urutan_timeline(p_proyek, p_ids, p_dasar) — SECURITY INVOKER */
export async function simpanUrutanTimeline(k: Konteks, a: { p_proyek: string | null; p_ids: string[] | null; p_dasar: unknown }) {
  if (k.uid == null || !(await adminProyek(k))) throw new GalatRpc("Hanya Owner/Admin Pusat yang dapat mengatur urutan");
  const ids = a.p_ids;
  if (ids == null || ids.length < 1 || ids.length > 2000 || ids.some((x) => x == null) || new Set(ids).size !== ids.length || !objek(a.p_dasar))
    throw new GalatRpc("Susunan kegiatan tidak valid");
  if (!(await satu(k, "SELECT id FROM proyek WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_proyek]))) throw new GalatRpc("Proyek tidak tersedia");
  const rows = await q(k, "SELECT id, urutan FROM jadwal_proyek WHERE proyek_id = ? AND deleted_at IS NULL ORDER BY id FOR UPDATE", [a.p_proyek]);
  const aktual = Object.fromEntries(rows.map((r) => [String(r.id), Number(r.urutan)]));
  if (!samaJsonb(aktual, a.p_dasar) || rows.length !== ids.length || ids.some((x) => !(x in aktual))) throw new GalatRpc("Jadwal telah berubah. Muat ulang halaman sebelum menyusun kembali");
  let n = 0;
  for (let i = 0; i < ids.length; i++) n += (await ubah(k, "jadwal_proyek", "id = ? AND proyek_id = ? AND deleted_at IS NULL", [ids[i], a.p_proyek], { urutan: i + 1 })).length;
  if (n !== rows.length) throw new GalatRpc("Urutan belum tersimpan seluruhnya");
  return null;
}

// ---- nota belanja proyek ----
const angkaTeks = (v: unknown, tipe: "numeric" | "bigint") => {
  const s = teks(v); if (s == null) return null;
  const re = tipe === "bigint" ? /^\s*[+-]?\d+\s*$/ : /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i;
  if (!re.test(s)) throw new GalatRpc(`invalid input syntax for type ${tipe}: "${s}"`);
  return Number(s);
};
const tanggalTeks = (v: unknown) => { const s = teks(v); if (s == null) return null; if (!/^\s*\d{4}-\d{2}-\d{2}\s*$/.test(s)) throw new GalatRpc(`invalid input syntax for type date: "${s}"`); return s.trim(); };
const uuidTeks = (v: unknown) => { const s = teks(v); if (s == null || s === "") return null; if (!/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(s)) throw new GalatRpc(`invalid input syntax for type uuid: "${s}"`); return s.toLowerCase(); };
const boolTeks = (v: unknown) => { const s = teks(v); if (s == null) return null; if (/^\s*(t|true|y|yes|on|1)\s*$/i.test(s)) return true; if (/^\s*(f|false|n|no|off|0)\s*$/i.test(s)) return false; throw new GalatRpc(`invalid input syntax for type boolean: "${s}"`); };
const bulat = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
const sama = (x: unknown, y: string | null) => (x == null ? y == null : y != null && String(x) === keUtcMikro(y));

/** simpan_belanja_proyek(p_id, p_proyek, p_versi, p_data) → proyek_internal.simpan_belanja */
export async function simpanBelanjaProyek(k: Konteks, a: { p_id: string | null; p_proyek: string | null; p_versi: string | null; p_data: unknown }) {
  const u = k.uid, d = a.p_data, g = (kk: string) => (objek(d) ? d[kk] : undefined);
  if (u == null || !(await adminProyek(k))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  const nama = (await satu(k, "SELECT nama FROM pengguna WHERE id = ? AND status = 'aktif'", [u]))?.nama;
  if (nama == null) throw new GalatRpc("Akun tidak aktif");
  if (!(await satu(k, "SELECT id FROM proyek WHERE id = ? AND deleted_at IS NULL FOR UPDATE", [a.p_proyek]))) throw new GalatRpc("Proyek tidak tersedia");
  const b = await satu(k, "SELECT * FROM belanja_proyek WHERE id = ? FOR UPDATE", [a.p_id]);
  if (b) {
    if (b.proyek_id !== a.p_proyek || b.batal_at != null) throw new GalatRpc("Nota tidak tersedia");
    if (a.p_versi == null && b.dibuat_oleh === u && samaJsonb(typeof b.permintaan_awal === "string" ? JSON.parse(b.permintaan_awal) : b.permintaan_awal, d ?? null)) return a.p_id;
    if (!sama(b.updated_at, a.p_versi)) throw new GalatRpc("Nota sudah berubah. Muat ulang sebelum menyimpan");
  } else if (a.p_versi != null) throw new GalatRpc("Nota tidak ditemukan");
  const tgl = tanggalTeks(g("tanggal"));
  const toko = teks(g("toko")), pj = teks(g("penanggung_jawab"));
  if (tgl == null || toko == null || trimPg(toko) === "" || pj == null || trimPg(pj) === "") throw new GalatRpc("Tanggal, toko/penerima dan penanggung jawab wajib diisi");
  const items = g("items");
  if (!Array.isArray(items)) throw new GalatRpc("Isi rincian belanja");
  if (items.length < 1 || items.length > 200) throw new GalatRpc("Isi 1 sampai 200 barang per nota");
  const nota = nullif(teks(g("nota_path")));
  if (nota != null && !new RegExp(`^${a.p_proyek}/belanja/${a.p_id}/[a-f0-9-]+\\.(jpg|png|webp|pdf)$`).test(nota)) throw new GalatRpc("Lokasi nota tidak valid");
  if (nota != null && !(await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = 'proyek' AND name = ?", [nota]))) throw new GalatRpc("Bukti nota belum terunggah");
  let total = 0;
  for (const it of items) {
    const i = objek(it) ? it : {};
    const qty = angkaTeks(i.qty, "numeric"), harga = angkaTeks(i.harga_satuan, "bigint");
    if (qty == null || qty <= 0 || qty > 1e6 || Math.round(qty * 1000) / 1000 !== qty || harga == null || harga < 0 || harga > 1e12 || bulat(qty * harga) > 1e12)
      throw new GalatRpc("Jumlah atau harga barang tidak valid (maksimal 3 desimal untuk jumlah)");
    const rab = uuidTeks(i.item_rab_id);
    if (rab != null) {
      if (!(await satu(k, "SELECT 1 FROM item_rab WHERE id = ? AND proyek_id = ? AND deleted_at IS NULL LOCK IN SHARE MODE", [rab, a.p_proyek]))) throw new GalatRpc("Barang RAB tidak tersedia pada proyek ini");
    } else if (teks(i.nama) == null || trimPg(teks(i.nama)!) === "") throw new GalatRpc("Nama barang manual wajib diisi");
    total += bulat(qty * harga);
  }
  if (total <= 0 || total > 1e12) throw new GalatRpc("Total nota harus lebih dari nol dan maksimal 1 triliun");
  const bayar = Number((await satu(k, "SELECT COALESCE(SUM(jumlah), 0) n FROM belanja_proyek_bayar WHERE belanja_id = ? AND batal_at IS NULL", [a.p_id]))!.n);
  if (bayar > total) throw new GalatRpc("Total nota tidak boleh lebih kecil dari pembayaran tercatat");
  if (await satu(k, "SELECT 1 FROM belanja_proyek_bayar WHERE belanja_id = ? AND batal_at IS NULL AND tanggal < ?", [a.p_id, tgl])) throw new GalatRpc("Tanggal nota melewati pembayaran yang sudah tercatat");
  const nomor = teks(g("nomor_nota")), cat = teks(g("catatan"));
  const isi = { tanggal: tgl, toko: trimPg(toko), nomor_nota: nomor == null ? null : nullif(kiri(trimPg(nomor), 100)), penanggung_jawab: trimPg(pj),
    catatan: cat == null ? null : nullif(kiri(cat, 2000)), nota_path: nota, total, nota_dp: (boolTeks(g("nota_dp")) ?? false) ? 1 : 0 };
  if (!b) await sisip(k, "belanja_proyek", { id: a.p_id, proyek_id: a.p_proyek, ...isi, dibuat_oleh: u, nama_pencatat: nama, permintaan_awal: d });
  else {
    await ubah(k, "belanja_proyek", "id = ?", [a.p_id], { ...isi, updated_at: jamKini() });
    await hapus(k, "belanja_proyek_item", "belanja_id = ?", [a.p_id]);
  }
  let no = 0;
  for (const it of items) {
    const i = (objek(it) ? it : {}) as Json;
    no++;
    const rab = uuidTeks(i.item_rab_id);
    let nm: string, kat: string, sat: string | null;
    if (rab != null) { const r = (await satu(k, "SELECT nama, kategori, satuan FROM item_rab WHERE id = ?", [rab]))!; nm = r.nama; kat = r.kategori; sat = r.satuan ?? null; }
    else { nm = trimPg(teks(i.nama)!); const kt = teks(i.kategori); kat = kt == null || trimPg(kt) === "" ? "Lainnya" : trimPg(kt); const st = teks(i.satuan); sat = st == null ? null : nullif(kiri(trimPg(st), 40)); }
    await sisip(k, "belanja_proyek_item", { belanja_id: a.p_id, item_rab_id: rab, nama: nm == null ? null : kiri(nm, 200), kategori: kat == null ? null : kiri(kat, 100), satuan: sat,
      qty: teks(i.qty)!.trim(), harga_satuan: angkaTeks(i.harga_satuan, "bigint"), urutan: no });
  }
  const pb = g("pembayaran");
  if (!b && (angkaTeks(objek(pb) ? pb.jumlah : null, "bigint") ?? 0) > 0) {
    const versi = String((await satu(k, "SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') v FROM belanja_proyek WHERE id = ?", [a.p_id]))!.v);
    await bayarBelanjaProyek(k, { p_id: uuidTeks((pb as Json).id)!, p_belanja: a.p_id!, p_versi: versi + "+00", p_data: pb as Json });
  }
  return a.p_id;
}

/** proyek_internal.batalkan_belanja(p_id, p_versi, p_alasan) */
export async function batalkanBelanjaProyek(k: Konteks, a: { p_id: string | null; p_versi: string | null; p_alasan: string | null }) {
  if (k.uid == null || !(await adminProyek(k))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  const b = await satu(k, "SELECT * FROM belanja_proyek WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!b || b.batal_at != null) throw new GalatRpc("Nota tidak tersedia");
  if (!sama(b.updated_at, a.p_versi)) throw new GalatRpc("Nota sudah berubah. Muat ulang");
  if ([...trimPg(a.p_alasan ?? "")].length < 5) throw new GalatRpc("Isi alasan pembatalan minimal 5 karakter");
  if (await satu(k, "SELECT 1 FROM belanja_proyek_bayar WHERE belanja_id = ? AND batal_at IS NULL", [a.p_id])) throw new GalatRpc("Nota dengan pembayaran tidak dapat dibatalkan agar saldo tidak berubah tanpa pengembalian dana");
  const kini = jamKini();
  await ubah(k, "belanja_proyek", "id = ?", [a.p_id], { batal_at: kini, alasan_batal: kiri(trimPg(a.p_alasan!), 1000), updated_at: kini });
  return null;
}

/** proyek_internal.hapus_belanja(p_id, p_versi, p_alasan, p_akui_pembayaran) */
export async function hapusBelanjaProyek(k: Konteks, a: { p_id: string | null; p_versi: string | null; p_alasan: string | null; p_akui_pembayaran: boolean | null }) {
  const u = k.uid, alasan = a.p_alasan == null ? null : kiri(trimPg(a.p_alasan), 988);
  if (u == null || !(await adminProyek(k))) throw new GalatRpc("Hanya Owner/Admin Pusat");
  if (!(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'aktif'", [u]))) throw new GalatRpc("Akun tidak aktif");
  if ([...(alasan ?? "")].length < 5) throw new GalatRpc("Isi alasan hapus minimal 5 karakter");
  const b = await satu(k, "SELECT * FROM belanja_proyek WHERE id = ? FOR UPDATE", [a.p_id]);
  if (!b || !(await satu(k, "SELECT 1 FROM proyek WHERE id = ? AND deleted_at IS NULL", [b.proyek_id]))) throw new GalatRpc("Nota tidak tersedia");
  if (b.batal_at != null) { if (b.alasan_batal === `Hapus nota: ${alasan}`) return null; throw new GalatRpc("Nota sudah dihapus atau dibatalkan"); }
  if (!sama(b.updated_at, a.p_versi)) throw new GalatRpc("Nota sudah berubah. Muat ulang sebelum menghapus");
  const versiTeks = async () => String((await satu(k, "SELECT DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') v FROM belanja_proyek WHERE id = ?", [a.p_id]))!.v) + "+00";
  if (await satu(k, "SELECT 1 FROM belanja_proyek_bayar WHERE belanja_id = ? AND batal_at IS NULL", [a.p_id])) {
    if (!a.p_akui_pembayaran) throw new GalatRpc("Konfirmasi dampak pembayaran dan saldo sebelum menghapus");
    await koreksiBayarBelanjaProyek(k, { p_id: null, p_belanja: a.p_id!, p_versi: await versiTeks(), p_alasan: `Hapus nota: ${alasan}` });
  }
  await batalkanBelanjaProyek(k, { p_id: a.p_id, p_versi: await versiTeks(), p_alasan: `Hapus nota: ${alasan}` });
  return null;
}
