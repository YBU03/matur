// M5d: pengganti pemicu `siar_perubahan` (Realtime Broadcast), `sinyal_dashboard` dan `sinyal_antrean_pos`.
// Perubahan dicatat per transaksi di Konteks; sinyal dinaikkan sekali per outlet saat pemicu tertunda dijalankan
// (PG menaikkan revisi per baris — klien hanya memakai revisi sebagai sidik, jadi sekali per transaksi cukup),
// lalu topik disiarkan SETELAH COMMIT lewat hub (SSE) — topik sama persis dengan `src/lib/siaran.ts`.
import { EventEmitter } from "node:events";
import { q, satu, type Konteks } from "./rpc/dasar";

type Baris = Record<string, unknown>;
type Mode = "outlet" | "transaksi" | "sesi" | "proyek" | "global";

/** Tabel ber-pemicu `sinyal_dashboard(mode)` di PG (50 tabel). */
export const SINYAL: Record<string, Mode> = {
  transaksi: "outlet", sesi_kas: "outlet", biaya_outlet: "outlet", penjualan_manual: "outlet", produk_keluar: "outlet",
  belanja_bahan_outlet: "outlet", stok: "outlet", mutasi_stok: "outlet", setelan_stok_outlet: "outlet", kiriman: "outlet",
  absensi: "outlet", jadwal_shift: "outlet", pengajuan_izin: "outlet", tukar_shift: "outlet", laporan_bulanan: "outlet",
  perjanjian: "outlet", proyek: "outlet", karyawan: "outlet", laporan_internal: "outlet", titipan_masuk: "outlet", shift_outlet: "outlet",
  item_transaksi: "transaksi", pembayaran: "transaksi", revisi_aktual_kas: "sesi",
  item_rab: "proyek", belanja_proyek: "proyek", setoran_mitra: "proyek", pekerjaan: "proyek", desain_proyek: "proyek",
  usulan_tanggal: "proyek", jadwal_proyek: "proyek", checklist_proyek: "proyek", dokumen_proyek: "proyek", komentar_proyek: "proyek", catatan_proyek: "proyek",
  outlet: "global", menu: "global", kategori_menu: "global", bahan: "global", resep: "global", pengguna: "global", penugasan: "global",
  mitra: "global", perusahaan: "global", kategori_biaya: "global", foto_progres: "global", barang_titipan: "global", isi_titipan: "global", produsen_titipan: "global",
};
/** Tabel ber-pemicu `siar_perubahan` di PG. */
export const SIAR = new Set(["pengguna", "penugasan", "stok", "absensi", "pengajuan_izin", "tukar_shift", "titipan_masuk", "notifikasi", "sinyal_antrean_pos", "sinyal_dashboard"]);

type Catatan = { topik: Set<string>; dashboard: Map<string, boolean>; semua: boolean; antrean: Set<string> };
const catatan = new WeakMap<Konteks, Catatan>();
function ambil(k: Konteks): Catatan {
  let c = catatan.get(k);
  if (!c) catatan.set(k, (c = { topik: new Set(), dashboard: new Map(), semua: false, antrean: new Set() }));
  return c;
}
const teks = (v: unknown) => (v == null ? null : String(v));

function topikBaris(c: Catatan, tabel: string, b: Baris) {
  c.topik.add(`t:${tabel}`);
  if (b.outlet_id != null) c.topik.add(`t:${tabel}:outlet:${b.outlet_id}`);
  if (b.pengguna_id != null) c.topik.add(`t:${tabel}:pengguna:${b.pengguna_id}`);
  if (tabel === "pengguna" && b.id != null) c.topik.add(`t:pengguna:id:${b.id}`);
}
async function outletInduk(k: Konteks, mode: Mode, b: Baris): Promise<string | null | undefined> {
  const [tabel, kol] = mode === "transaksi" ? ["transaksi", "transaksi_id"] : mode === "sesi" ? ["sesi_kas", "sesi_id"] : ["proyek", "proyek_id"];
  if (b[kol] == null) return undefined;
  return teks((await satu(k, `SELECT outlet_id FROM \`${tabel}\` WHERE id = ?`, [b[kol]]))?.outlet_id) ?? undefined;
}
async function antreanDari(k: Konteks, tabel: string, b: Baris) {
  if (tabel === "transaksi") return b.mode === "asli" && b.status === "lunas" ? teks(b.outlet_id) : null;
  const t = b.transaksi_id == null ? null : await satu(k, "SELECT outlet_id FROM transaksi WHERE id = ? AND mode = 'asli' AND status = 'lunas'", [b.transaksi_id]);
  return teks(t?.outlet_id);
}

/**
 * Catat perubahan baris (dipanggil lapisan tulis.ts untuk setiap INSERT/UPDATE/DELETE baris, dan oleh tulisan SQL mentah).
 * `lama` null = INSERT, `baru` null = DELETE.
 */
export async function catatUbah(k: Konteks, tabel: string, lama: Baris | null, baru: Baris | null) {
  const mode = SINYAL[tabel], siar = SIAR.has(tabel), antre = tabel === "transaksi" || tabel === "item_transaksi";
  if (!mode && !siar && !antre) return;
  const c = ambil(k);
  for (const b of [baru, lama]) {
    if (!b) continue;
    if (siar) topikBaris(c, tabel, b);
    if (mode === "global") c.semua = true;
    else if (mode === "outlet") { if (b.outlet_id == null) c.semua = true; else c.dashboard.set(String(b.outlet_id), c.dashboard.get(String(b.outlet_id)) ?? false); }
    else if (mode) { const o = await outletInduk(k, mode, b); if (o) c.dashboard.set(o, c.dashboard.get(o) ?? false); }
    if (antre && (tabel === "transaksi" || b === baru || !baru || lama?.transaksi_id !== baru?.transaksi_id)) { const o = await antreanDari(k, tabel, b); if (o) c.antrean.add(o); }
  }
  (k.tunda ??= new Map()).set("~sinyal", terapkanSinyal);
}
/** Versi ringkas untuk SQL mentah yang outlet-nya diketahui (mis. checkout POS): tandai beberapa tabel sekaligus. */
export async function catatOutlet(k: Konteks, outlet: string | null, tabel: string[], opsi: { pengguna?: string | null; antrean?: boolean } = {}) {
  for (const t of tabel) await catatUbah(k, t, null, { outlet_id: outlet, pengguna_id: opsi.pengguna ?? null });
  if (opsi.antrean && outlet) ambil(k).antrean.add(outlet);
}

async function naikkan(k: Konteks, tabel: "sinyal_dashboard" | "sinyal_antrean_pos", outlet: string, gudang: boolean) {
  if (tabel === "sinyal_dashboard")
    await k.c.query(`INSERT INTO sinyal_dashboard (outlet_id) VALUES (?) ON DUPLICATE KEY UPDATE revisi = revisi + 1,
      gudang_revisi = gudang_revisi + ?, berubah_at = UTC_TIMESTAMP(6)`, [outlet, gudang ? 1 : 0]);
  else await k.c.query("INSERT INTO sinyal_antrean_pos (outlet_id) VALUES (?) ON DUPLICATE KEY UPDATE revisi = revisi + 1, berubah_at = UTC_TIMESTAMP(6)", [outlet]);
  topikBaris(ambil(k), tabel, { outlet_id: outlet });
}
/** Pemicu tertunda: naikkan revisi sinyal sekali per outlet (dijalankan jalankanTunda sebelum COMMIT). */
async function terapkanSinyal(k: Konteks) {
  const c = ambil(k);
  const ada = new Set((await q(k, "SELECT id FROM outlet")).map((r) => String(r.id)));
  const target = c.semua ? new Map([...ada].map((o) => [o, true])) : c.dashboard;
  for (const [o, g] of [...target].sort()) if (ada.has(o)) await naikkan(k, "sinyal_dashboard", o, g);
  for (const o of [...c.antrean].sort()) if (ada.has(o)) await naikkan(k, "sinyal_antrean_pos", o, false);
  c.dashboard.clear(); c.antrean.clear(); c.semua = false;
}

// ---------------- hub siaran (setelah COMMIT) ----------------
const hub = new EventEmitter();
hub.setMaxListeners(0);
/** Ambil & kosongkan topik yang menunggu disiarkan (panggil setelah COMMIT berhasil; buang bila rollback). */
export function ambilTopik(k: Konteks): string[] {
  const c = catatan.get(k);
  if (!c) return [];
  const t = [...c.topik].sort();
  catatan.delete(k);
  return t;
}
export const buangTopik = (k: Konteks) => { catatan.delete(k); };
/** Siarkan "ubah" ke topik (setara realtime.send('{}', 'ubah', topik, true)). */
export function terbitkan(topik: string[]) { for (const t of topik) hub.emit(t, t); }

/** Kebijakan realtime.messages "dengar siaran matoer": hanya pengguna login; topik t:*; notifikasi hanya milik sendiri. */
export function bolehDengar(uid: string | null, topik: string) {
  if (uid == null || !topik.startsWith("t:")) return false;
  return !topik.startsWith("t:notifikasi") || topik === `t:notifikasi:pengguna:${uid}`;
}
/** Dengarkan topik; kembalikan fungsi berhenti. */
export function dengar(uid: string | null, topik: string[], fn: (topik: string) => void): () => void {
  const sah = [...new Set(topik)].filter((t) => bolehDengar(uid, t));
  for (const t of sah) hub.on(t, fn);
  return () => { for (const t of sah) hub.off(t, fn); };
}
/**
 * Handler SSE untuk GET /api/siaran?topik=a&topik=b (dipasang saat aplikasi beralih ke MySQL).
 * Satu proses Node: hub di memori. Bila kelak >1 proses, ganti hub dengan Redis/pub-sub atau polling `sinyal_*`.
 */
export function sseSiaran(uid: string | null, topik: string[], sinyalBatal: AbortSignal): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const kirim = (s: string) => { try { ctrl.enqueue(enc.encode(s)); } catch { /* sudah ditutup */ } };
      const sah = topik.filter((t) => bolehDengar(uid, t));
      kirim(`event: siap\ndata: ${JSON.stringify(sah)}\n\n`);
      const berhenti = dengar(uid, sah, (t) => kirim(`event: ubah\ndata: ${JSON.stringify(t)}\n\n`));
      const detak = setInterval(() => kirim(": detak\n\n"), 25000);
      sinyalBatal.addEventListener("abort", () => { berhenti(); clearInterval(detak); try { ctrl.close(); } catch { /* */ } });
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
