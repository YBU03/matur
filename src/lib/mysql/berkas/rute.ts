// M5c: handler HTTP untuk berkas — dipasang ke app/api/berkas/* saat aplikasi dialihkan ke MySQL (di luar M5).
//   GET  /api/berkas/publik/<bucket>/<nama>           → bucket publik (menu, qris)
//   GET  /api/berkas/tanda/<bucket>/<nama>?token=…    → tautan bertanda (createSignedUrl)
//   PUT  /api/berkas/unggah-tanda/<bucket>/<nama>?token=… → unggah bertanda (uploadToSignedUrl), butuh sesi pembuat token
import { denganPengguna } from "../db";
import { BUCKET, unduh, unduhDenganTanda, unggahDenganTanda } from "./index";

const kirim = (isi: Buffer, mime: string, publik: boolean) => new Response(new Uint8Array(isi), {
  headers: { "content-type": mime, "cache-control": publik ? "public, max-age=3600" : "private, max-age=60", "x-content-type-options": "nosniff" },
});
const gagal = (e: unknown) => new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Galat" }), { status: /not found|tidak valid/i.test(String((e as Error)?.message)) ? 404 : 400, headers: { "content-type": "application/json" } });

export async function getPublik(bucket: string, nama: string) {
  if (!BUCKET[bucket]?.publik) return gagal(new Error("Object not found"));
  try { const r = await denganPengguna(null, (c) => unduh({ c, uid: null }, bucket, nama)); return kirim(r.isi, r.mime, true); } catch (e) { return gagal(e); }
}
export async function getTanda(token: string) {
  try { const r = await denganPengguna(null, (c) => unduhDenganTanda({ c, uid: null }, token)); return kirim(r.isi, r.mime, false); } catch (e) { return gagal(e); }
}
export async function putUnggahTanda(uid: string | null, token: string, isi: Buffer, mime: string) {
  try {
    const r = await denganPengguna(uid, async (c) => { await c.beginTransaction(); try { const h = await unggahDenganTanda({ c, uid }, token, isi, mime); await c.commit(); return h; } catch (e) { await c.rollback(); throw e; } });
    return Response.json({ Key: r.path });
  } catch (e) { return gagal(e); }
}
