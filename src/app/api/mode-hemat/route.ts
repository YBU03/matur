import { createClient } from "@supabase/supabase-js";
import { SETELAN_HEMAT_AWAL } from "@/lib/mode-hemat";

// Setelan Mode Hemat (bukan rahasia). Dibaca sekali per tab (cache 30 menit di browser), tanpa sesi.
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await sb.rpc("setelan_mode_hemat");
    return Response.json(data ?? SETELAN_HEMAT_AWAL, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch {
    return Response.json(SETELAN_HEMAT_AWAL);
  }
}
