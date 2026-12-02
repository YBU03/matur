"use server";
import { getSession } from "./session";
import { supabaseServer } from "./supabase/server";
import { revalidatePath } from "next/cache";
export async function hapusFotoAbsen(paths: string[]) {
  const s = await getSession();
  if (!s?.active || !["owner", "admin_pusat"].includes(s.active.role))
    return { error: "Tidak diizinkan" };
  if (
    !Array.isArray(paths) ||
    !paths.length ||
    paths.length > 100 ||
    paths.some((p) => typeof p !== "string")
  )
    return { error: "Pilih 1–100 foto" };
  const db = await supabaseServer();
  const { data: job, error } = await db.rpc("foto_absen_siapkan_hapus", {
    p_paths: paths,
    p_otomatis: false,
  });
  if (error) return { error: "Daftar foto belum dapat diperiksa. Coba lagi." };
  if (!job?.id) return { error: "Foto sudah dibersihkan. Muat ulang daftar." };
  const { error: hapusError } = await db.storage
    .from("absensi")
    .remove(job.files.map((f: { path: string }) => f.path));
  const { error: logError } = await db.rpc("foto_absen_selesaikan_hapus", {
    p_id: job.id,
    p_berhasil: !hapusError,
  });
  revalidatePath("/pengaturan/foto-absen");
  revalidatePath("/pengaturan/maintenance");
  revalidatePath("/absensi");
  revalidatePath("/karyawan/absen");
  if (hapusError)
    return { error: "Foto belum dapat dihapus. Catatan absensi tetap utuh." };
  if (logError)
    return {
      error:
        "Foto telah dihapus, tetapi pencatatan penyelesaiannya belum berhasil. Periksa Log Aktivitas.",
    };
  return { jumlah: job.files.length as number };
}

export async function aturRetensiFoto(
  hari: number,
  jadwal: string,
  versi?: number,
  simpan = false,
) {
  const s = await getSession();
  if (!s?.active || !["owner", "admin_pusat"].includes(s.active.role))
    return { error: "Tidak diizinkan" };
  if (![7, 30].includes(hari) || !["harian", "akhir_bulan"].includes(jadwal))
    return { error: "Pilihan tidak valid" };
  const db = await supabaseServer();
  const { data, error } = await db.rpc("pengaturan_retensi_foto", {
    p_hari: hari,
    p_jadwal: jadwal,
    p_versi: versi ?? null,
    p_simpan: simpan,
  });
  if (error)
    return {
      error: "Pengaturan belum tersimpan. Muat ulang dan periksa kembali.",
    };
  if (simpan) {
    revalidatePath("/pengaturan/foto-absen");
    revalidatePath("/pengaturan/maintenance");
  }
  return {
    data: data as {
      hari: number;
      jadwal: string;
      versi: number;
      jumlah: number;
      bytes: number;
    },
  };
}

export async function lihatFotoAbsen(path: string) {
  const s = await getSession();
  if (!s?.active || !["owner", "admin_pusat"].includes(s.active.role))
    return { error: "Tidak diizinkan" };
  if (
    typeof path !== "string" ||
    !path ||
    path.length > 1024 ||
    path.startsWith("/") ||
    path.split("/").some((p) => p === "." || p === "..")
  )
    return { error: "Foto tidak valid" };
  const db = await supabaseServer();
  const { data, error } = await db.storage
    .from("absensi")
    .createSignedUrl(path, 60);
  if (error || !data?.signedUrl)
    return { error: "Foto tidak tersedia atau sudah dibersihkan." };
  return { url: data.signedUrl };
}
