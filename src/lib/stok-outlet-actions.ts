"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "./supabase/server";
import { getSession } from "./session";
import type { LaporanStokOutlet } from "./stok-outlet";
export async function perintahStokOutlet(
  p: Record<string, unknown>,
): Promise<{ ok?: string; error?: string; id?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("kelola_stok_outlet", { p });
  if (error) return { error: error.message };
  for (const path of [
    "/stok/outlet",
    "/stok",
    "/stok-realtime",
    "/gudang/kiriman",
    "/operasional/kiriman",
  ])
    revalidatePath(path);
  return data as { ok: string; id: string };
}
export async function bacaLaporanStok(p: {
  outlet: string | null;
  awal: string;
  akhir: string;
  bahan?: string | null;
  batas?: string;
  waktu?: string;
  id?: string;
}): Promise<{ data?: LaporanStokOutlet; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("laporan_stok_outlet", {
    p_outlet: p.outlet,
    p_awal: p.awal,
    p_akhir: p.akhir,
    p_bahan: p.bahan ?? null,
    p_cursor_waktu: p.waktu ?? null,
    p_cursor_id: p.id ?? null,
    p_batas: p.batas ?? null,
  });
  return error ? { error: error.message } : { data: data as LaporanStokOutlet };
}
export async function fotoStokOutlet(
  form: FormData,
): Promise<{ path?: string; error?: string }> {
  const s = await getSession();
  if (!s?.active) return { error: "Silakan login" };
  const file = form.get("file");
  const outlet = String(form.get("outlet"));
  if (
    !(file instanceof File) ||
    !file.size ||
    file.size > 5242880 ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    !/^[0-9a-f-]{36}$/.test(outlet)
  )
    return { error: "Gunakan foto JPG/PNG/WebP maksimal 5 MB" };
  const path = `${outlet}/${s.userId}/${crypto.randomUUID()}.${file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"}`;
  const db = await supabaseServer();
  const { error } = await db.storage
    .from("stok-outlet-bukti")
    .upload(path, file, { contentType: file.type });
  return error ? { error: error.message } : { path };
}
export async function bukaFotoStok(
  path: string,
): Promise<{ url?: string; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.storage
    .from("stok-outlet-bukti")
    .createSignedUrl(path, 120);
  return error ? { error: error.message } : { url: data.signedUrl };
}
/** Kartu stok bahan per tanggal untuk satu outlet (maks. 93 hari). Hanya baca. */
export async function kartuStokHarian(
  outlet: string,
  awal: string,
  akhir: string,
): Promise<{ data?: import("./kartu-stok-harian").DataKartuStok; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("kartu_stok_harian", { p_outlet: outlet, p_awal: awal, p_akhir: akhir });
  return error ? { error: error.message.replace(/^.*?ERROR:\s*/, "") } : { data: data as import("./kartu-stok-harian").DataKartuStok };
}
export type CekResep = {
  tanpa_resep: { menu_id: string; nama: string; induk: string | null; terjual: number; terakhir: string }[];
  titipan_tanpa_barang: { menu_id: string; nama: string; induk: string | null; terjual: number; terakhir: string }[];
  bahan_tak_terpakai: { bahan_id: string; nama: string; satuan: string; kategori: string | null }[];
  takaran_janggal: { menu_id: string; menu: string; bahan: string; takaran: number; satuan: string }[];
  bahan_terhapus: { menu_id: string; menu: string; bahan: string; takaran: number; satuan: string; pengganti: string | null }[];
  titipan_tanpa_harga?: { menu_id: string; nama: string; harga_jual: number }[];
  harga_janggal?: { bahan_id: string; nama: string; satuan: string; harga_pokok: number; acuan: number; satuan_beli: string; konversi: number }[];
  hari: number;
};
/** Pemeriksaan kelengkapan resep: menu terjual yang tidak mengurangi bahan, bahan tak terpakai, takaran janggal. Hanya baca. */
export async function cekResepMenu(outlet: string | null, hari = 30): Promise<{ data?: CekResep; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("cek_resep_menu", { p_outlet: outlet, p_hari: hari });
  return error ? { error: error.message.replace(/^.*?ERROR:\s*/, "") } : { data: data as CekResep };
}

export type BelumTerpotong = {
  dari: string;
  sampai: string;
  transaksi: number;
  bahan: { bahan_id: string; nama: string; urutan: number | null; satuan: string; jumlah: number; nilai: number }[];
  menu: { nama: string; qty: number; transaksi: number; terakhir: string }[];
};
/** Penjualan lunas yang belum memotong stok bahan (resep menu baru diisi setelah terjual). Hanya baca. */
export async function stokBelumTerpotong(outlet: string, dari?: string, sampai?: string): Promise<{ data?: BelumTerpotong; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("stok_belum_terpotong", { p_outlet: outlet, p_dari: dari ?? null, p_sampai: sampai ?? null });
  return error ? { error: error.message.replace(/^.*?ERROR:\s*/, "") } : { data: data as BelumTerpotong };
}
/** Potong susulan memakai resep saat ini (Owner/Admin Pusat/Finance). Idempoten: transaksi yang sudah terpotong dilewati. */
export async function potongSusulanStok(outlet: string, dari: string, sampai: string): Promise<{ ok?: string; error?: string }> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("potong_susulan_stok", { p_outlet: outlet, p_dari: dari, p_sampai: sampai, p_kunci: `${outlet}:${dari}:${sampai}` });
  if (error) return { error: error.message.replace(/^.*?ERROR:\s*/, "") };
  for (const path of ["/stok/outlet", "/stok-masuk-keluar", "/stok", "/stok-realtime"]) revalidatePath(path);
  return { ok: (data as { ok: string }).ok };
}
