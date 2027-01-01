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
  if (process.env.MATOER_DB === "mysql") {
    // Mode MariaDB: port jalur manual fungsi Edge retensi-foto-absen dijalankan langsung di server.
    const { hapusFotoAbsenManual } = await import("./mysql/tugas");
    const h = await hapusFotoAbsenManual(s.userId, paths).catch(() => ({ status: 500, body: { error: "Foto belum dapat dihapus. Catatan absensi tetap utuh." } as Record<string, unknown> }));
    if (h.status !== 200) return { error: typeof h.body?.error === "string" ? h.body.error : "Foto belum dapat dihapus. Catatan absensi tetap utuh." };
    for (const r of ["/pengaturan/foto-absen", "/pengaturan/maintenance", "/absensi", "/karyawan/absen"]) revalidatePath(r);
    return { jumlah: Number((h.body as Record<string, unknown>)?.removed) || 0 };
  }
  const db = await supabaseServer();
  const { data: auth } = await db.auth.getSession();
  const token = auth.session?.access_token;
  if (!token)
    return { error: "Sesi Admin berakhir. Muat ulang lalu masuk kembali." };
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/retensi-foto-absen`,
      {
        method: "POST",
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ manual_paths: paths }),
        cache: "no-store",
      },
    );
  } catch {
    return {
      error: "Koneksi ke layanan penghapusan gagal. Foto tetap tersimpan.",
    };
  }
  const result = await response.json().catch(() => null);
  if (!response.ok)
    return {
      error:
        typeof result?.error === "string"
          ? result.error
          : "Foto belum dapat dihapus. Catatan absensi tetap utuh.",
    };
  revalidatePath("/pengaturan/foto-absen");
  revalidatePath("/pengaturan/maintenance");
  revalidatePath("/absensi");
  revalidatePath("/karyawan/absen");
  return { jumlah: Number(result?.removed) || 0 };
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
