import { supabaseServer } from "@/lib/supabase/server";
import { aktif, tidakAda } from "@/lib/mysql/klien/rute";

export async function POST() {
  if (!aktif()) return tidakAda();
  await (await supabaseServer()).auth.signOut();
  return Response.json({ ok: true });
}
