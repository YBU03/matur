"use server";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { POS_ROLES } from "@/lib/roles";
import type { Order } from "@/app/kasir/(terminal)/antrean/queue";

// Same scope as the initial page; outlet identity is always taken from the session.
export async function muatAntreanBarista(expectedOutlet: string): Promise<{
  orders?: Order[];
  error?: string;
}> {
  const s = await getSession();
  if (
    !s?.active?.outletId ||
    s.active.outletId !== expectedOutlet ||
    !POS_ROLES.includes(s.active.role)
  )
    return {
      error:
        "Sesi antrean berakhir. Masuk kembali saat tidak sedang bertransaksi.",
    };
  const db = await supabaseServer();
  const { data, error } = await db
    .from("transaksi")
    .select(
      "id, nomor, kanal, tipe, pelanggan, meja, status_pesanan, created_at, item_transaksi(nama, qty, catatan)",
    )
    .eq("outlet_id", s.active.outletId)
    .eq("status", "lunas")
    .eq("mode", "asli")
    .neq("status_pesanan", "diambil")
    .gte("created_at", new Date(Date.now() - 12 * 3600_000).toISOString())
    .order("created_at");
  if (error)
    return {
      error:
        "Antrean belum dapat diperbarui. Daftar terakhir tetap ditampilkan.",
    };
  return { orders: (data ?? []) as Order[] };
}
