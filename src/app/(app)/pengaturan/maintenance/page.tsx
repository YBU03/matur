import { notFound } from "next/navigation";
import { MaintenanceHub } from "./hub";
import { KEBAL_MAINTENANCE, statusMaintenance } from "@/lib/maintenance";
import { getSession } from "@/lib/session";
import { FotoAbsenContent } from "../foto-absen/content";

export default async function Maintenance({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; dari?: string; sampai?: string }>;
}) {
  const s = await getSession();
  if (!s?.active || !KEBAL_MAINTENANCE.includes(s.active.role)) notFound();
  const sp = await searchParams;
  const tab = sp.tab === "foto" || sp.tab === "mode" ? sp.tab : "ringkasan";
  // Only load photo inventory when its tab is requested. No timer/polling.
  const m = tab !== "foto" ? await statusMaintenance() : null;
  return (
    <MaintenanceHub tab={tab} m={m}>
      {tab === "foto" ? (
        <FotoAbsenContent searchParams={Promise.resolve(sp)} />
      ) : null}
    </MaintenanceHub>
  );
}
