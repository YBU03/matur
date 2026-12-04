import { LaporanHubLinks } from "@/components/laporan-hub-links";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { LAPORAN_COLS, type Laporan, type Perusahaan } from "@/lib/laporan";
import { LaporanDokumen } from "../laporan-dokumen";
const BOLEH = ["owner", "admin_pusat", "finance", "manajer_area", "mitra"];

export default async function DetailLaporan({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const s = await getSession();
  if (!s?.active || !BOLEH.includes(s.active.role)) notFound();
  const supabase = await supabaseServer();
  const [{ data, error }, { data: pt }] = await Promise.all([
    supabase
      .from("laporan_bulanan")
      .select(`${LAPORAN_COLS}, sumber_excel`)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("perusahaan")
      .select("nama, alamat, email, telepon")
      .limit(1)
      .maybeSingle(),
  ]);
  if (error) throw new Error("Laporan belum dapat dimuat.");
  if (!data) notFound();
  const l = data as unknown as Laporan;
  const { data: semua, error: semuaError } = await supabase
    .from("laporan_bulanan")
    .select(LAPORAN_COLS)
    .eq("outlet_id", l.outlet_id)
    .eq("mode", "asli")
    .lte("periode", l.periode)
    .is("deleted_at", null)
    .order("periode");
  if (semuaError) throw new Error("Riwayat laporan belum dapat dimuat.");
  return (
    <LaporanDokumen
      pendamping={<LaporanHubLinks laporan={l} />}
      l={l}
      pt={pt as Perusahaan | null}
      semua={(semua ?? []) as unknown as Laporan[]}
    />
  );
}
