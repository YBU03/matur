import { supabaseServer } from "@/lib/supabase/server";
import { aktif, namaBerkas, tidakAda } from "@/lib/mysql/klien/rute";

// Unggah dari peramban dengan sesi login (setara storage.from(bucket).upload di klien Supabase; kebijakan bucket diperiksa).
export async function POST(req: Request, { params }: { params: Promise<{ bucket: string; nama: string[] }> }) {
  if (!aktif()) return tidakAda();
  const p = await params;
  const isi = Buffer.from(await req.arrayBuffer());
  const { data, error } = await (await supabaseServer()).storage.from(p.bucket).upload(namaBerkas(p.nama), isi, {
    contentType: req.headers.get("content-type") ?? "application/octet-stream",
    upsert: req.headers.get("x-upsert") === "true",
  });
  return Response.json({ data, error }, { status: error ? Number((error as { statusCode?: string }).statusCode ?? 400) : 200 });
}
