import { getPublik } from "@/lib/mysql/berkas/rute";
import { aktif, namaBerkas, tidakAda } from "@/lib/mysql/klien/rute";

export async function GET(_: Request, { params }: { params: Promise<{ bucket: string; nama: string[] }> }) {
  if (!aktif()) return tidakAda();
  const p = await params;
  return getPublik(p.bucket, namaBerkas(p.nama));
}
