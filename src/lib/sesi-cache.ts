import type { supabaseServer } from "./supabase/server";

// Cache singkat profil+penugasan per pengguna di memori server (Hostinger = satu proses Node yang terus hidup).
// Hanya untuk tampilan/menu; hak akses data tetap diperiksa RLS di database pada setiap query.
// Perubahan peran/status terlihat paling lambat SESI_TTL; pengubah di aplikasi ini memanggil lupakanSesi().
const SESI_TTL = 30_000;
type Tugas = { peran: string; outlet_id: string | null; outlet: unknown };
type ProfilTugas = { profil: { nama: string; status: string } | null; tugas: Tugas[] | null };
const sesiCache = new Map<string, { nilai: ProfilTugas; habis: number }>();

export async function profilDanTugas(supabase: Awaited<ReturnType<typeof supabaseServer>>, id: string): Promise<ProfilTugas> {
  const kini = Date.now();
  const c = sesiCache.get(id);
  if (c && c.habis > kini) return c.nilai;
  const [{ data: profil, error: e1 }, { data: tugas, error: e2 }] = await Promise.all([
    supabase.from("pengguna").select("nama, status").eq("id", id).single(),
    supabase.from("penugasan").select("peran, outlet_id, outlet(nama)").eq("pengguna_id", id),
  ]);
  const nilai: ProfilTugas = { profil, tugas: tugas as Tugas[] | null };
  // jangan simpan hasil gagal agar request berikutnya mencoba lagi
  if (!e1 && !e2) {
    sesiCache.set(id, { nilai, habis: kini + SESI_TTL });
    if (sesiCache.size > 1000) for (const [k, v] of sesiCache) if (v.habis <= kini) sesiCache.delete(k);
  }
  return nilai;
}

/** hapus cache sesi (semua atau satu pengguna) setelah peran/status/nama diubah */
export function lupakanSesi(id?: string) {
  if (id) sesiCache.delete(id);
  else sesiCache.clear();
}

