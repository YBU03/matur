import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { LAPORAN_COLS, type Laporan, type Perusahaan } from "@/lib/laporan";
import { PratinjauLaporan } from "../pratinjau-laporan";
export default async function PreviewInternal({
  searchParams,
}: {
  searchParams: Promise<{ outlet?: string; bulan?: string }>;
}) {
  const s = await getSession();
  if (
    !s?.active ||
    !["owner", "admin_pusat", "finance"].includes(s.active.role)
  )
    notFound();
  const q = await searchParams;
  if (!q.outlet || !/^\d{4}-\d{2}$/.test(q.bulan ?? "")) notFound();
  const db = await supabaseServer();
  const [{ data: d, error: dError }, { data: pt }] = await Promise.all([
    db
      .from("laporan_internal")
      .select("snapshot,updated_at")
      .eq("outlet_id", q.outlet)
      .eq("periode", q.bulan + "-01")
      .maybeSingle(),
    db
      .from("perusahaan")
      .select("nama,alamat,email,telepon")
      .limit(1)
      .maybeSingle(),
  ]);
  if (dError) throw new Error("Preview internal belum dapat dimuat.");
  if (!d?.snapshot)
    redirect(`/laporan/proyeksi?outlet=${q.outlet}&bulan=${q.bulan}`);
  const { data: riwayat, error: riwayatError } = await db
    .from("laporan_bulanan")
    .select(LAPORAN_COLS)
    .eq("outlet_id", q.outlet)
    .eq("mode", "asli")
    .lt("periode", q.bulan + "-01")
    .is("deleted_at", null)
    .order("periode");
  if (riwayatError) throw new Error("Riwayat laporan belum dapat dimuat.");
  return (
    <PratinjauLaporan
      l={d.snapshot as Laporan}
      pt={pt as Perusahaan | null}
      semua={(riwayat ?? []) as unknown as Laporan[]}
      versi={d.updated_at}
      kembaliHref={`/laporan/proyeksi?outlet=${q.outlet}&bulan=${q.bulan}`}
    />
  );
}
