import { type NextRequest } from "next/server";
import { alihkan } from "@/lib/url-publik";
import { POS_ROLES, type Role } from "@/lib/roles";
import { getSession, setActive } from "@/lib/session";

// Tetapkan peran & outlet POS yang aktif, lalu buka layar kasir/antrean.
export async function GET(req: NextRequest) {
  const role = req.nextUrl.searchParams.get("role") as Role | null;
  const outletId = req.nextUrl.searchParams.get("outlet");
  const s = await getSession();
  const ok = !!s && !!role && POS_ROLES.includes(role) && s.assignments.some((a) => a.role === role && a.outletId === outletId);
  if (!ok) return alihkan("/kasir");
  await setActive({ role: role!, outletId });
  return alihkan("/karyawan");
}
