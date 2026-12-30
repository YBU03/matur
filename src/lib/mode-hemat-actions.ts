"use server";
import { supabaseServer } from "./supabase/server";
import type { SetelanHemat } from "./mode-hemat";

export async function simpanModeHemat(s: SetelanHemat): Promise<{ ok?: string; error?: string }> {
  const db = await supabaseServer();
  const { error } = await db.rpc("atur_mode_hemat", {
    p: { aktif: !!s.aktif, menit: Math.round(Number(s.menit)), tenang_mulai: Math.round(Number(s.tenang_mulai)), tenang_selesai: Math.round(Number(s.tenang_selesai)), keluar_menit: Math.round(Number(s.keluar_menit) || 0) },
  });
  return error ? { error: error.message } : { ok: "Setelan Mode Hemat tersimpan." };
}
