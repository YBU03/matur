import { klienTerpisah } from "@/lib/supabase/server";
import { kirimPesanPush, type PesanPush } from "@/lib/push-kirim";

// Endpoint kirim push dengan rahasia (x-push-secret). Sejak 2 Jan 2027 pengingat shift & stok menipis dikirim
// langsung oleh tugas terjadwal Hostinger (src/lib/mysql/notif-terjadwal.ts); endpoint ini tetap untuk kompatibilitas.
export async function POST(req: Request) {
  const secret = process.env.PUSH_SECRET;
  if (!secret || req.headers.get("x-push-secret") !== secret) return new Response("ditolak", { status: 401 });
  const { pesan } = (await req.json()) as { pesan: PesanPush[] };
  const { terkirim, mati } = await kirimPesanPush(pesan ?? []);
  if (mati.length) {
    const db = klienTerpisah();
    await db.rpc("hapus_langganan_mati", { p_secret: secret, p_endpoints: mati });
  }
  return Response.json({ terkirim, mati: mati.length });
}
