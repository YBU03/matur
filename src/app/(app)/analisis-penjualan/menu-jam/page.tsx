import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { hariJakarta } from "@/lib/komparasi-periode";
import { PERAN_ANALISIS } from "@/lib/analisis-penjualan";
import { ambilMenuJam } from "../actions";
import { MenuJamView } from "./view";

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const s = await getSession();
  if (!s?.active || !PERAN_ANALISIS.includes(s.active.role)) notFound();
  const sp = await searchParams;
  const today = hariJakarta();
  const awal = { dari: today.slice(0, 7) + "-01", sampai: today, outlet_ids: s.active.outletId ? [s.active.outletId] : [], kanal: "", menu_ids: [] as string[] };
  const hasil = await ambilMenuJam(awal);
  const tab = sp.tab === "rekap" || sp.tab === "jam" ? sp.tab : "menu";
  return <MenuJamView awal={awal} awalData={hasil.data} awalError={hasil.error} tabAwal={tab} />;
}
