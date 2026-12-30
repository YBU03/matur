"use server";
import type { FilterMenuJam, HasilMenuJam } from "@/lib/analisis-menu-jam";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import {
  PERAN_ANALISIS,
  validasiFilter,
  type FilterPenjualan,
  type AnalisisPenjualan,
} from "@/lib/analisis-penjualan";
export async function ambilAnalisis(
  p: FilterPenjualan,
  halaman = 0,
  sidik?: string,
): Promise<{ data?: AnalisisPenjualan; error?: string }> {
  try {
    const s = await getSession();
    if (!s?.active || !PERAN_ANALISIS.includes(s.active.role))
      return { error: "Tidak diizinkan" };
    validasiFilter(p);
    if (s.active.outletId && p.outlet !== s.active.outletId)
      return { error: "Pilih outlet sesuai akses Anda" };
    const db = await supabaseServer();
    const { data, error } = await db.rpc("analisis_penjualan", {
      p: { ...p, halaman, sidik },
    });
    return error
      ? { error: error.message }
      : { data: data as AnalisisPenjualan };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : "Data belum dapat dimuat",
    };
  }
}

/** Analisis Menu & Jam (hanya baca). HPP dikosongkan server untuk Marketing. */
export async function ambilMenuJam(p: FilterMenuJam): Promise<{ data?: HasilMenuJam; error?: string }> {
  const s = await getSession();
  if (!s?.active || !PERAN_ANALISIS.includes(s.active.role)) return { error: "Tidak diizinkan" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.dari) || !/^\d{4}-\d{2}-\d{2}$/.test(p.sampai)) return { error: "Tanggal tidak valid" };
  const db = await supabaseServer();
  const { data, error } = await db.rpc("analisis_menu_jam", { p });
  return error ? { error: error.message.replace(/^.*?ERROR:\s*/, "") } : { data: data as HasilMenuJam };
}
