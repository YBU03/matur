import { getTanda } from "@/lib/mysql/berkas/rute";
import { aktif, tidakAda } from "@/lib/mysql/klien/rute";

export async function GET(req: Request) {
  if (!aktif()) return tidakAda();
  return getTanda(new URL(req.url).searchParams.get("token") ?? "");
}
