import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// Cache tautan bertanda tangan (signed URL) di memori server.
// Tautan berlaku 1 jam; dipakai ulang selama masih tersisa >15 menit,
// sehingga foto yang sama tidak diminta tanda tangan baru di setiap render.
// Hanya untuk path yang sudah diotorisasi pemanggil (mis. hasil RPC yang memeriksa hak akses).
const BERLAKU = 3600;
const SISA_MIN = 15 * 60 * 1000;
const simpan = new Map<string, { url: string; habis: number }>();

export async function tautanFoto(db: SupabaseClient, bucket: string, paths: string[]): Promise<Map<string, string>> {
  const hasil = new Map<string, string>();
  const kurang: string[] = [];
  const kini = Date.now();
  for (const p of new Set(paths.filter(Boolean))) {
    const c = simpan.get(`${bucket}/${p}`);
    if (c && c.habis - kini > SISA_MIN) hasil.set(p, c.url);
    else kurang.push(p);
  }
  if (kurang.length) {
    const { data } = await db.storage.from(bucket).createSignedUrls(kurang, BERLAKU);
    for (const d of data ?? []) {
      if (!d.path || !d.signedUrl) continue;
      hasil.set(d.path, d.signedUrl);
      simpan.set(`${bucket}/${d.path}`, { url: d.signedUrl, habis: kini + BERLAKU * 1000 });
    }
    if (simpan.size > 2000) {
      for (const [k, v] of simpan) if (v.habis - kini <= SISA_MIN) simpan.delete(k);
    }
  }
  return hasil;
}
