// M5c: pengganti Supabase Storage — metadata di `storage__objects`, isi file di backend (disk; S3 menyusul sesuai
// keputusan pemilik), akses lewat kebijakan.ts, tautan bertanda HMAC untuk unduh/unggah langsung dari peramban.
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { GalatRpc, satu, type Konteks } from "../rpc/dasar";
import { punyaPeran } from "../rpc/izin";
import { izinBerkas, type Objek } from "./kebijakan";

/** Batas ukuran & tipe per bucket (salinan storage.buckets produksi). */
export const BUCKET: Record<string, { publik: boolean; maks: number; mime: string[] }> = {
  menu: { publik: true, maks: 2097152, mime: ["image/jpeg", "image/png", "image/webp"] },
  proyek: { publik: false, maks: 10485760, mime: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
  absensi: { publik: false, maks: 3145728, mime: ["image/jpeg", "image/png", "image/webp"] },
  qris: { publik: true, maks: 3145728, mime: ["image/png", "image/jpeg", "image/webp"] },
  "operasional-bukti": { publik: false, maks: 5242880, mime: ["image/jpeg", "image/png", "image/webp"] },
  profil: { publik: false, maks: 3145728, mime: ["image/jpeg", "image/png", "image/webp"] },
  "dokumen-gudang": { publik: false, maks: 2097152, mime: ["image/png", "image/jpeg"] },
  "snap-sandbox-bukti": { publik: false, maks: 5242880, mime: ["image/png", "image/jpeg", "application/pdf"] },
  "subsidi-bukti": { publik: false, maks: 5242880, mime: ["image/jpeg", "image/png", "application/pdf"] },
  "stok-outlet-bukti": { publik: false, maks: 5242880, mime: ["image/jpeg", "image/png", "image/webp"] },
  "laporan-bukti-bayar": { publik: false, maks: 5242880, mime: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
};

// ---------------- backend isi file ----------------
export interface Backend {
  simpan(bucket: string, nama: string, isi: Buffer): Promise<void>;
  baca(bucket: string, nama: string): Promise<Buffer | null>;
  hapus(bucket: string, nama: string): Promise<void>;
}
/** Nama objek aman: tanpa segmen kosong/'.'/'..', tanpa backslash/NUL, ≤ 1024 karakter. */
export function namaAman(nama: string) {
  return nama.length > 0 && nama.length <= 1024 && !/[\\\u0000]/.test(nama) && nama.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}
/** Disk lokal: MATOER_BERKAS_DIR/<bucket>/<nama>. Tulis atomik (file sementara lalu rename). */
export class BackendDisk implements Backend {
  constructor(private akar = process.env.MATOER_BERKAS_DIR ?? "") { if (!akar) throw new Error("MATOER_BERKAS_DIR belum diatur"); }
  private jalur(bucket: string, nama: string) {
    if (!BUCKET[bucket] || !namaAman(nama)) throw new GalatRpc("Nama file tidak valid");
    const akar = resolve(this.akar), p = resolve(akar, bucket, ...nama.split("/"));
    if (!p.startsWith(join(akar, bucket) + sep)) throw new GalatRpc("Nama file tidak valid");
    return p;
  }
  async simpan(bucket: string, nama: string, isi: Buffer) {
    const p = this.jalur(bucket, nama);
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, isi);
    await rename(tmp, p);
  }
  async baca(bucket: string, nama: string) {
    try { return await readFile(this.jalur(bucket, nama)); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  }
  async hapus(bucket: string, nama: string) { await rm(this.jalur(bucket, nama), { force: true }); }
}
let backendAktif: Backend | null = null;
export const aturBackend = (b: Backend | null) => { backendAktif = b; };
const backend = () => (backendAktif ??= new BackendDisk());

// ---------------- operasi (setara storage API) ----------------
const objek = (k: Konteks, bucket: string, nama: string) => satu(k, "SELECT * FROM storage__objects WHERE bucket_id = ? AND BINARY name = ?", [bucket, nama]);
function cekIsi(bucket: string, nama: string, isi: Buffer, mime: string) {
  const b = BUCKET[bucket];
  if (!b) throw new GalatRpc("Bucket not found");
  if (!namaAman(nama)) throw new GalatRpc("Nama file tidak valid");
  if (isi.length > b.maks) throw new GalatRpc("The object exceeded the maximum allowed size");
  if (!b.mime.includes(mime)) throw new GalatRpc(`mime type ${mime} is not supported`);
}

/** upload(bucket, nama, isi, {upsert}) — metadata dulu (transaksi pemanggil), lalu isi file. */
export async function unggah(k: Konteks, bucket: string, nama: string, isi: Buffer, mime: string, opsi: { upsert?: boolean } = {}) {
  cekIsi(bucket, nama, isi, mime);
  const lama = await objek(k, bucket, nama);
  const o: Objek = { bucket_id: bucket, name: nama, created_at: lama?.created_at };
  const meta = JSON.stringify({ size: isi.length, mimetype: mime, eTag: `"${createHash("md5").update(isi).digest("hex")}"`, contentLength: isi.length, cacheControl: "max-age=3600" });
  if (lama) {
    if (!opsi.upsert) throw new GalatRpc("The resource already exists");
    if (!(await izinBerkas(k, "ganti", o))) throw new GalatRpc("new row violates row-level security policy");
    await k.c.query("UPDATE storage__objects SET owner = ?, ukuran = ?, mimetype = ?, metadata = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [k.uid, isi.length, mime, meta, lama.id]);
  } else {
    if (!(await izinBerkas(k, "unggah", o))) throw new GalatRpc("new row violates row-level security policy");
    await k.c.query("INSERT INTO storage__objects (bucket_id, name, owner, ukuran, mimetype, metadata) VALUES (?, ?, ?, ?, ?, ?)", [bucket, nama, k.uid, isi.length, mime, meta]);
  }
  await backend().simpan(bucket, nama, isi);
  return { path: nama };
}

/** download(bucket, nama) — bucket publik boleh tanpa login. */
export async function unduh(k: Konteks, bucket: string, nama: string) {
  const o = await objek(k, bucket, nama);
  if (!o || !(BUCKET[bucket]?.publik || (await izinBerkas(k, "baca", { bucket_id: bucket, name: nama, created_at: o.created_at })))) throw new GalatRpc("Object not found");
  const isi = await backend().baca(bucket, nama);
  if (!isi) throw new GalatRpc("Object not found");
  return { isi, mime: (o.mimetype as string) ?? "application/octet-stream" };
}

/** matur_internal.jaga_foto_absensi (BEFORE DELETE storage.objects) */
async function jagaFotoAbsensi(k: Konteks, o: Record<string, unknown>, layanan: boolean) {
  if (o.bucket_id !== "absensi" || !(await satu(k, "SELECT 1 FROM absensi WHERE masuk_foto = ? OR pulang_foto = ?", [o.name, o.name]))) return;
  const log = await satu(k, `SELECT 1 FROM log_aktivitas l WHERE l.entitas = 'storage.absensi' AND l.aksi = 'hapus_foto_absen_dimulai'
    AND JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.status')) = 'menunggu' AND l.waktu > UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE
    AND JSON_CONTAINS(JSON_EXTRACT(l.nilai_baru, '$.files'), JSON_OBJECT('path', ?))
    AND ((JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.otomatis')) = 'true' AND l.pengguna_id IS NULL AND ? AND EXISTS (SELECT 1 FROM retensi_absen_internal__pengaturan r WHERE r.id AND ? < UTC_TIMESTAMP(6) - INTERVAL r.hari DAY
      AND (r.jadwal = 'harian' OR DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR) >= LAST_DAY(UTC_TIMESTAMP() + INTERVAL 7 HOUR) - INTERVAL 7 DAY)))
      OR (JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.otomatis')) = 'false' AND l.pengguna_id = ? AND ?)
      OR (JSON_UNQUOTE(JSON_EXTRACT(l.nilai_baru, '$.otomatis')) = 'false' AND l.pengguna_id IS NOT NULL AND ?)) LIMIT 1`,
  [o.name, layanan ? 1 : 0, o.created_at, k.uid, (await punyaPeran(k, ["owner", "admin_pusat"])) ? 1 : 0, layanan ? 1 : 0]);
  if (!log) throw new GalatRpc("Foto absensi hanya dapat dihapus melalui proses pembersihan yang tercatat");
}

/** remove(bucket, [nama]) — hanya yang lolos kebijakan dihapus (seperti storage API); `layanan` = peran service (tugas terjadwal). */
export async function hapusBerkas(k: Konteks, bucket: string, nama: string[], opsi: { layanan?: boolean } = {}) {
  const terhapus: string[] = [];
  for (const n of nama) {
    const o = await satu(k, "SELECT * FROM storage__objects WHERE bucket_id = ? AND BINARY name = ? FOR UPDATE", [bucket, n]);
    if (!o) continue;
    if (!opsi.layanan && !(await izinBerkas(k, "hapus", { bucket_id: bucket, name: n, created_at: o.created_at }))) continue;
    await jagaFotoAbsensi(k, o, !!opsi.layanan);
    await k.c.query("DELETE FROM storage__objects WHERE id = ?", [o.id]);
    terhapus.push(n);
  }
  // isi file dihapus setelah metadata; bila transaksi batal, file yatim dibersihkan tugas pemeriksa (lihat dokumen M5)
  for (const n of terhapus) await backend().hapus(bucket, n);
  return terhapus;
}

// ---------------- tautan bertanda ----------------
const kunciTanda = () => {
  const k = Buffer.from(process.env.MATOER_KUNCI_RAHASIA ?? "", "base64");
  if (k.length !== 32) throw new Error("MATOER_KUNCI_RAHASIA belum diatur (32 byte base64)");
  return Buffer.from(hkdfSync("sha256", k, Buffer.alloc(0), "matoer-berkas-v1", 32));
};
type Tanda = { b: string; n: string; a: "baca" | "unggah"; e: number; u?: string | null; x?: boolean };
const b64 = (b: Buffer) => b.toString("base64url");
function tandatangani(t: Tanda) {
  const isi = b64(Buffer.from(JSON.stringify(t)));
  return `${isi}.${b64(createHmac("sha256", kunciTanda()).update(isi).digest())}`;
}
/** Periksa token; lempar bila palsu/kedaluwarsa. */
export function periksaTanda(token: string, aksi: "baca" | "unggah"): Tanda {
  const [isi, sig] = token.split(".");
  if (!isi || !sig) throw new GalatRpc("Invalid signature");
  const harus = createHmac("sha256", kunciTanda()).update(isi).digest(), dapat = Buffer.from(sig, "base64url");
  if (dapat.length !== harus.length || !timingSafeEqual(dapat, harus)) throw new GalatRpc("Invalid signature");
  const t = JSON.parse(Buffer.from(isi, "base64url").toString("utf8")) as Tanda;
  if (t.a !== aksi) throw new GalatRpc("Invalid signature");
  if (t.e < Math.floor(Date.now() / 1000)) throw new GalatRpc("Token expired");
  return t;
}
/** createSignedUrl(bucket, nama, detik) — izin baca diperiksa saat membuat tautan. */
export async function urlBertanda(k: Konteks, bucket: string, nama: string, detik: number) {
  const o = await objek(k, bucket, nama);
  if (!o || !(await izinBerkas(k, "baca", { bucket_id: bucket, name: nama, created_at: o.created_at }))) throw new GalatRpc("Object not found");
  const token = tandatangani({ b: bucket, n: nama, a: "baca", e: Math.floor(Date.now() / 1000) + Math.max(1, Math.floor(detik)) });
  return { signedUrl: `/api/berkas/tanda/${encodeURIComponent(bucket)}/${nama.split("/").map(encodeURIComponent).join("/")}?token=${token}`, token };
}
/** createSignedUploadUrl(bucket, nama) — izin unggah diperiksa sekarang dan saat token dipakai (2 jam, seperti Supabase). */
export async function urlUnggahBertanda(k: Konteks, bucket: string, nama: string, opsi: { upsert?: boolean } = {}) {
  if (!BUCKET[bucket] || !namaAman(nama)) throw new GalatRpc("Nama file tidak valid");
  const lama = await objek(k, bucket, nama);
  if (lama && !opsi.upsert) throw new GalatRpc("The resource already exists");
  if (!(await izinBerkas(k, lama ? "ganti" : "unggah", { bucket_id: bucket, name: nama, created_at: lama?.created_at }))) throw new GalatRpc("new row violates row-level security policy");
  const token = tandatangani({ b: bucket, n: nama, a: "unggah", e: Math.floor(Date.now() / 1000) + 7200, u: k.uid, x: !!opsi.upsert });
  return { path: nama, token, signedUrl: `/api/berkas/unggah-tanda/${encodeURIComponent(bucket)}/${nama.split("/").map(encodeURIComponent).join("/")}?token=${token}` };
}
/** uploadToSignedUrl — dijalankan atas nama pembuat token (kebijakan diperiksa ulang). */
export async function unggahDenganTanda(k: Konteks, token: string, isi: Buffer, mime: string) {
  const t = periksaTanda(token, "unggah");
  if (k.uid !== (t.u ?? null)) throw new GalatRpc("Invalid signature");
  return unggah(k, t.b, t.n, isi, mime, { upsert: t.x });
}
/** Unduh lewat tautan bertanda (tanpa sesi). */
export async function unduhDenganTanda(k: Konteks, token: string) {
  const t = periksaTanda(token, "baca");
  const o = await objek(k, t.b, t.n);
  const isi = o ? await backend().baca(t.b, t.n) : null;
  if (!o || !isi) throw new GalatRpc("Object not found");
  return { isi, mime: (o.mimetype as string) ?? "application/octet-stream" };
}
/** getPublicUrl — hanya bucket publik (menu, qris). */
export function urlPublik(bucket: string, nama: string) {
  if (!BUCKET[bucket]?.publik) throw new GalatRpc("Bucket bukan publik");
  return `/api/berkas/publik/${encodeURIComponent(bucket)}/${nama.split("/").map(encodeURIComponent).join("/")}`;
}
