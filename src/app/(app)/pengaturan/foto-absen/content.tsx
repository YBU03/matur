import { RetensiFoto, type Retensi } from "./retensi";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { FotoAbsenPanel, type DaftarFoto } from "./panel";
export async function FotoAbsenContent({
  searchParams,
}: {
  searchParams: Promise<{ dari?: string; sampai?: string }>;
}) {
  const s = await getSession();
  if (!s?.active || !["owner", "admin_pusat"].includes(s.active.role))
    notFound();
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const dari = sp.dari ?? today.slice(0, 7) + "-01",
    sampai = sp.sampai ?? today;
  const db = await supabaseServer();
  const [{ data, error }, konfigurasi] = await Promise.all([
    db.rpc("daftar_foto_absen_hapus", { d: dari, a: sampai }),
    db.rpc("pengaturan_retensi_foto"),
  ]);
  return (
    <>
      <div className="mx-auto mb-5 max-w-5xl">
        <RetensiFoto
          awal={konfigurasi.error ? null : (konfigurasi.data as Retensi)}
        />
      </div>
      <FotoAbsenPanel
        key={JSON.stringify([
          dari,
          sampai,
          error ? null : data?.files?.map((f: { path: string }) => f.path),
        ])}
        dari={dari}
        sampai={sampai}
        data={error ? null : (data as DaftarFoto)}
        error={
          error
            ? "Rentang tidak valid atau daftar belum dapat dimuat. Pilih maksimal 366 hari sampai hari ini."
            : undefined
        }
      />
    </>
  );
}
