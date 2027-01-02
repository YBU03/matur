// M5d: pengganti pg_cron + fungsi Edge `retensi-foto-absen`. Dijalankan server (cron Hostinger/VPS memanggil
// POST /api/tugas/<nama> dengan header x-tugas-kunci, atau proses Node memanggil jalankanTugas langsung).
// Semua tugas berjalan sebagai peran layanan (service_role) dan menyiarkan perubahan setelah COMMIT.
import { timingSafeEqual } from "node:crypto";
import { transaksiPengguna, denganPengguna } from "./db";
import type { Konteks } from "./rpc/dasar";
import { panggilRpc } from "./rpc/index";
import { bacaRahasiaNama } from "./rahasia";
import { ambilTopik, buangTopik, terbitkan } from "./siaran";
import { hapusBerkas } from "./berkas/index";

/** Jadwal setara cron.job Supabase (UTC). */
export const JADWAL = {
  "kosongkan-sampah": "15 19 * * *",
  "tutup-kas-otomatis": "23 * * * *",
  "bersihkan-foto-absen-30-hari": "0 20 * * *",
  "pengingat-shift": "*/10 * * * *",
  "notif-stok": "7 * * * *",
} as const;
export type NamaTugas = keyof typeof JADWAL;

/** Satu transaksi sebagai service_role (uid opsional untuk aksi atas nama admin), siarkan setelah COMMIT. */
export async function sebagaiLayanan<T>(fn: (k: Konteks) => Promise<T>, uid: string | null = null): Promise<T> {
  let topik: string[] = [];
  const h = await transaksiPengguna(uid, async (c) => {
    const k: Konteks = { c, uid, layanan: true };
    try { const r = await fn(k); topik = ambilTopik(k); return r; } catch (e) { buangTopik(k); throw e; }
  });
  terbitkan(topik);
  return h;
}

/** Port fungsi Edge retensi-foto-absen (jalur otomatis). */
export async function jalankanRetensiFoto(dryRun = true) {
  const kunci = await denganPengguna(null, (c) => bacaRahasiaNama(c, "retensi_foto_absen_secret"));
  if (!kunci || !/^[a-f0-9]{64}$/.test(kunci)) return { error: "Unauthorized" };
  const antre = () => sebagaiLayanan((k) => panggilRpc(k, "antrean_foto_absen_bersih", { p_kunci: kunci }) as Promise<string[]>);
  let paths = await antre();
  if (dryRun) return { dry_run: true, eligible_batch: paths.length };
  let removed = 0;
  for (let batch = 0; batch < 10 && paths.length; batch++) {
    const job = await sebagaiLayanan((k) => panggilRpc(k, "foto_absen_siapkan_hapus", { p_paths: paths, p_otomatis: true, p_kunci: kunci }) as Promise<{ id: string | null; files: { path: string }[] }>);
    if (!job.id) break;
    let sukses = false;
    try {
      await sebagaiLayanan((k) => hapusBerkas(k, "absensi", job.files.map((f) => f.path), { layanan: true }));
      sukses = true;
      removed += job.files.length;
    } finally {
      await sebagaiLayanan((k) => panggilRpc(k, "foto_absen_selesaikan_hapus", { p_id: job.id, p_berhasil: sukses, p_kunci: kunci }));
    }
    paths = await antre();
  }
  return { removed, remaining_batch: paths.length };
}

/** Port jalur manual fungsi Edge (Owner/Admin Pusat memilih foto di halaman retensi). */
export async function hapusFotoAbsenManual(uid: string, paths: unknown) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 100 || paths.some((p) => typeof p !== "string" || !p || p.length > 1024 || p.startsWith("/") || p.split("/").some((x) => x === "." || x === "..")))
    return { status: 400, body: { error: "Pilihan foto tidak valid." } };
  let job: { id: string | null; files: { path: string }[] };
  try {
    job = await transaksiPengguna(uid, (c) => panggilRpc({ c, uid }, "foto_absen_siapkan_hapus", { p_paths: [...new Set(paths as string[])], p_otomatis: false }) as Promise<typeof job>);
  } catch { return { status: 403, body: { error: "Admin tidak berwenang atau daftar foto berubah. Muat ulang daftar." } }; }
  if (!job.id) return { status: 200, body: { removed: 0, alreadyCleaned: true } };
  const daftar = job.files.map((f) => f.path);
  let sukses = false;
  try {
    await sebagaiLayanan((k) => hapusBerkas(k, "absensi", daftar, { layanan: true }), uid);
    sukses = true;
  } catch { return { status: 500, body: { error: "Storage menolak penghapusan. Catatan absensi tetap utuh." } }; }
  finally {
    await transaksiPengguna(uid, (c) => panggilRpc({ c, uid }, "foto_absen_selesaikan_hapus", { p_id: job.id, p_berhasil: sukses })).catch(() => {});
  }
  return { status: 200, body: { removed: daftar.length } };
}

/** Jalankan tugas terjadwal berdasarkan nama cron Supabase. */
export async function jalankanTugas(nama: NamaTugas) {
  switch (nama) {
    case "kosongkan-sampah": return sebagaiLayanan((k) => panggilRpc(k, "kosongkan_sampah"));
    case "tutup-kas-otomatis": return sebagaiLayanan((k) => panggilRpc(k, "tutup_kas_otomatis"));
    case "bersihkan-foto-absen-30-hari": {
      // setara retensi_absen_internal.jalankan(false): hanya jalan bila jadwal harian atau 7 hari terakhir bulan (dicek di SQL_LAYAK)
      return jalankanRetensiFoto(false);
    }
    case "pengingat-shift": return (await import("./notif-terjadwal")).kirimPengingatShift();
    case "notif-stok": return (await import("./notif-terjadwal")).kirimNotifStok();
  }
}

/** Handler POST /api/tugas/<nama>: kunci dari env MATOER_TUGAS_KUNCI (≥ 32 karakter), dibandingkan waktu-konstan. */
export async function ruteTugas(nama: string, kunciHeader: string | null) {
  const kunci = process.env.MATOER_TUGAS_KUNCI ?? "";
  const a = Buffer.from(kunci), b = Buffer.from(kunciHeader ?? "");
  if (kunci.length < 32 || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!(nama in JADWAL)) return Response.json({ error: "Tugas tidak dikenal" }, { status: 404 });
  try { return Response.json({ ok: true, hasil: await jalankanTugas(nama as NamaTugas) ?? null }, { headers: { "cache-control": "no-store" } }); }
  catch (e) { console.error("tugas_gagal", nama, e instanceof Error ? e.message : e); return Response.json({ error: "Tugas gagal" }, { status: 500 }); }
}

/**
 * Pengganti helper `rpc(nama, body)` di fungsi Edge (matoer-bni, matoer-snap-sandbox): panggilan service_role
 * langsung ke port MySQL. Saat beralih, `handleBni/handleInbound/handleSnap` (supabase/functions/_shared) dipanggil
 * dari route Next.js dengan adaptor ini, tanpa lompatan HTTP ke Supabase.
 */
export const rpcLayanan = (nama: string, body: Record<string, unknown> = {}) => sebagaiLayanan((k) => panggilRpc(k, nama, body));
/** Adaptor handleBni / handleInbound (sama persis dengan index.js matoer-bni). */
export const adaptorBni = {
  config: () => rpcLayanan("bni_gateway_konfigurasi"),
  limit: (p_kunci: string, p_limit: number) => rpcLayanan("bni_gateway_batas", { p_kunci, p_limit }),
  receive: (p: Record<string, unknown>, p_hash: string, p_client: string) => rpcLayanan("bni_gateway_terima", {
    p_client, p_event: p.eventId, p_kode: p.outletCode, p_ref: p.referenceNo, p_hash, p_payload: p, p_test: p.test === true }),
};
export const adaptorBniInbound = {
  config: (p_id: string) => rpcLayanan("bni_inbound_config", { p_id }),
  limit: (p_kunci: string, p_limit: number) => rpcLayanan("bni_gateway_batas", { p_kunci, p_limit }),
  receive: (p_client: string, p_external: string, p_hash: string, p_payload: unknown) => rpcLayanan("bni_inbound_receive", { p_client, p_external, p_hash, p_payload }),
};
