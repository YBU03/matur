import { createClient } from "@supabase/supabase-js";

// SEMENTARA (migrasi hosting 12 Des 2026): menyalin PIN_PEPPER & VAPID_PRIVATE_KEY ke Supabase Vault
// dengan token sekali pakai. Tidak pernah mengembalikan nilai rahasia. Dihapus setelah dipakai.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  const pin = process.env.PIN_PEPPER ?? "";
  const vapid = process.env.VAPID_PRIVATE_KEY ?? "";
  if (!token || !pin || !vapid) return Response.json({ ok: false, alasan: "tidak lengkap" }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
  const { error } = await db.rpc("simpan_rahasia_migrasi", { p_token: token, p_pin_pepper: pin, p_vapid_private: vapid });
  if (error) return Response.json({ ok: false, alasan: "ditolak" }, { status: 403 });
  return Response.json({ ok: true, panjang_pin: pin.length, panjang_vapid: vapid.length });
}
