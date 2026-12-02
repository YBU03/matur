import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { hariJakarta } from "@/lib/komparasi-periode";
import { PERAN_ANALISIS, type FilterPenjualan } from "@/lib/analisis-penjualan";
import { ambilAnalisis } from "./actions";
import { AnalisisView } from "./view";
export default async function Page() {
  const s = await getSession();
  if (!s?.active || !PERAN_ANALISIS.includes(s.active.role)) notFound();
  const today = hariJakarta();
  const awal: FilterPenjualan = {
    outlet: s.active.outletId ?? "",
    dari: today.slice(0, 7) + "-01",
    sampai: today,
    hari: [1, 2, 3, 4, 5, 6, 7],
    semua_jam: true,
    jam_mulai: "07:00",
    jam_selesai: "10:00",
    kanal: "",
    promo: "",
  };
  const hasil = await ambilAnalisis(awal);
  return (
    <AnalisisView
      awal={awal}
      awalData={hasil.data}
      awalError={hasil.error}
      terkunci={!!s.active.outletId}
    />
  );
}
