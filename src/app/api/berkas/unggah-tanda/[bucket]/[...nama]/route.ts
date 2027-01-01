import { putUnggahTanda } from "@/lib/mysql/berkas/rute";
import { aktif, tidakAda, uidPermintaan } from "@/lib/mysql/klien/rute";

export async function PUT(req: Request) {
  if (!aktif()) return tidakAda();
  const isi = Buffer.from(await req.arrayBuffer());
  return putUnggahTanda(await uidPermintaan(), new URL(req.url).searchParams.get("token") ?? "", isi, req.headers.get("content-type") ?? "application/octet-stream");
}
