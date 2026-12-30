"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "./supabase/server";
import { pesanGalat } from "./pesan-galat";

export type AksiDaftarBarang =
  | { aksi: "tambah"; nama: string; satuan: string; kelompok: string; kategori: string; urutan: number; stok_min?: number; outlet_ids: string[] }
  | { aksi: "ubah"; id: string; nama: string; kelompok: string; kategori: string; urutan: number; stok_min: number }
  | { aksi: "ubah_satuan"; id: string; satuan: string; faktor: number }
  | { aksi: "hapus" | "pulihkan"; id: string }
  | { aksi: "tambah_outlet"; id: string; outlet_id: string };

/** Tambah / edit / ubah satuan / hapus-arsip / pulihkan barang (bahan) — RPC daftar_barang_aksi, dicatat di log. */
export async function aksiDaftarBarang(p: AksiDaftarBarang): Promise<{ ok?: string; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("daftar_barang_aksi", { p });
  if (error) return { error: pesanGalat(error.message, "Gagal menyimpan") };
  for (const path of ["/stok-masuk-keluar", "/stok/outlet", "/gudang/stok", "/hpp-menu", "/stok"]) revalidatePath(path);
  return { ok: (data as { ok?: string })?.ok ?? "Tersimpan." };
}
