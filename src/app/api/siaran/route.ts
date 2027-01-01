import { sseSiaran } from "@/lib/mysql/siaran";
import { aktif, tidakAda, uidPermintaan } from "@/lib/mysql/klien/rute";

// Realtime MariaDB: Server-Sent Events, satu koneksi per tab untuk banyak topik (pengganti Supabase Broadcast).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(req: Request) {
  if (!aktif()) return tidakAda();
  const topik = new URL(req.url).searchParams.getAll("topik").slice(0, 50);
  const uid = await uidPermintaan();
  if (!uid) return new Response("Sesi berakhir", { status: 401 });
  return sseSiaran(uid, topik, req.signal);
}
