import { ruteTugas } from "@/lib/mysql/tugas";
import { aktif, tidakAda } from "@/lib/mysql/klien/rute";

// Tugas terjadwal (pengganti pg_cron) — dipanggil cron Hostinger dengan header x-tugas-kunci.
export const dynamic = "force-dynamic";
export async function POST(req: Request, { params }: { params: Promise<{ nama: string }> }) {
  if (!aktif()) return tidakAda();
  return ruteTugas((await params).nama, req.headers.get("x-tugas-kunci"));
}
