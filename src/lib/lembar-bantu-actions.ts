"use server";

import { supabaseServer } from "./supabase/server";

/** Simpan lembar bantu Mode Spreadsheet (teks rumus & kolom bantu). Tidak mengubah angka resmi Catatan Harian. */
export async function simpanLembarBantu(
  outletId: string,
  bulan: string,
  b: { kolom: { id: string; label: string }[]; isi: Record<string, string>; rumus: Record<string, string> },
  versi: number,
): Promise<{ versi?: number; error?: string }> {
  if (!/^\d{4}-\d{2}$/.test(bulan)) return { error: "Bulan tidak valid." };
  const db = await supabaseServer();
  const { data, error } = await db.rpc("simpan_lembar_bantu", { p_outlet: outletId, p_bulan: bulan, p_kolom: b.kolom, p_isi: b.isi, p_rumus: b.rumus, p_versi: versi });
  if (error) return { error: /could not find the function/i.test(error.message) ? "Penyimpanan rumus sedang disiapkan, coba lagi nanti." : error.message.replace(/^.*?ERROR:\s*/, "") };
  return { versi: Number((data as { versi?: number })?.versi ?? versi + 1) };
}
