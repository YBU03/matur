import { redirect } from "next/navigation";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ dari?: string; sampai?: string }>;
}) {
  const s = await getSession();
  if (!s?.active || !["owner", "admin_pusat"].includes(s.active.role))
    notFound();
  const sp = await searchParams;
  const q = new URLSearchParams({ tab: "foto" });
  if (sp.dari) q.set("dari", sp.dari);
  if (sp.sampai) q.set("sampai", sp.sampai);
  redirect(`/pengaturan/maintenance?${q}`);
}
