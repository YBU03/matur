"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "./session";
import { supabaseServer } from "./supabase/server";
import { PENGELOLA_MENU, type VarianMenuInput } from "./menu-varian";

/** Simpan kemasan (anak menu) + pilihan Gula/Extra satu menu sekaligus. */
export async function simpanVarianMenu(p: VarianMenuInput): Promise<{ ok?: string; error?: string }> {
  const s = await getSession();
  if (!s?.active || !PENGELOLA_MENU.includes(s.active.role)) return { error: "Tidak berwenang mengatur varian menu." };
  const db = await supabaseServer();
  const { error } = await db.rpc("atur_varian_menu", { p });
  if (error) return { error: error.message };
  for (const path of ["/master/menu", "/master/varian", "/kasir/pos", "/hpp-menu", `/menu-varian/${p.menu_id}`]) revalidatePath(path);
  return { ok: "Varian & kemasan tersimpan. POS memakai harga baru setelah halaman kasir dimuat ulang." };
}

/** Ganti resep dasar satu menu/kemasan (dipakai POS untuk potong stok & HPP). */
export async function simpanResep(menuId: string, bahan: { bahan_id: string; takaran: number; satuan?: string | null }[]): Promise<{ ok?: string; error?: string }> {
  const s = await getSession();
  if (!s?.active || (!PENGELOLA_MENU.includes(s.active.role) && s.active.role !== "finance")) return { error: "Tidak berwenang mengatur resep." };
  const db = await supabaseServer();
  const { error } = await db.rpc("atur_resep_menu", { p: { menu_id: menuId, bahan: bahan.map((b) => ({ bahan_id: b.bahan_id, takaran: String(Math.round(b.takaran * 1000) / 1000), satuan: b.satuan?.trim().slice(0, 20) || null })) } });
  if (error) return { error: error.message };
  for (const path of ["/hpp-menu", "/master/resep", "/kasir/pos"]) revalidatePath(path);
  revalidatePath("/menu-varian/[id]", "page");
  return { ok: "Resep tersimpan. Penjualan berikutnya memakai resep ini untuk potong stok & HPP." };
}

/** Jumlah transaksi 60 hari terakhir dengan menu ini yang belum memotong stok (resep diisi setelah terjual). */
export async function menuBelumTerpotong(menuId: string): Promise<{ transaksi: number; qty: number } | null> {
  const db = await supabaseServer();
  const { data } = await db.rpc("menu_belum_terpotong", { p_menu: menuId });
  return (data as { transaksi: number; qty: number } | null) ?? null;
}
