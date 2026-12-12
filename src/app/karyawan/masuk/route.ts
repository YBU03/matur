import { NextRequest } from "next/server";
import { alihkan } from "@/lib/url-publik";
import { getSession, setActive } from "@/lib/session";
import { POS_ROLES } from "@/lib/roles";
export async function GET(req: NextRequest) {
  const s = await getSession();
  const outlet = req.nextUrl.searchParams.get("outlet");
  const tugas = s?.assignments
    .filter((a) => POS_ROLES.includes(a.role) && a.outletId === outlet)
    .sort(
      (a, b) =>
        ["spv", "kasir", "barista"].indexOf(a.role) -
        ["spv", "kasir", "barista"].indexOf(b.role),
    )[0];
  if (!tugas) return alihkan("/karyawan");
  await setActive(tugas);
  return alihkan("/karyawan");
}
