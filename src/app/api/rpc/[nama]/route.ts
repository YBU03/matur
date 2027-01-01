import { supabaseServer } from "@/lib/supabase/server";
import { aktif, tidakAda } from "@/lib/mysql/klien/rute";

// RPC dari peramban saat MariaDB (setara POST /rest/v1/rpc/<nama> PostgREST; hak & RLS diperiksa di server).
export const dynamic = "force-dynamic";
export async function POST(req: Request, { params }: { params: Promise<{ nama: string }> }) {
  if (!aktif()) return tidakAda();
  const { nama } = await params;
  if (!/^[a-z_][a-z0-9_]*$/.test(nama)) return tidakAda();
  const body = await req.json().catch(() => ({}));
  const { data, error } = await (await supabaseServer()).rpc(nama, body ?? {});
  return Response.json({ data, error }, { status: error ? 400 : 200, headers: { "cache-control": "no-store" } });
}
