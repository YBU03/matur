import { type NextRequest } from "next/server";
import { alihkan } from "@/lib/url-publik";
import { getSession, setActive } from "@/lib/session";

// Tetapkan peran & outlet aktif lewat request terpisah (sesi dibaca ulang), lalu buka dashboard.
export async function GET(req: NextRequest) {
  const role = req.nextUrl.searchParams.get("role");
  const outletId = req.nextUrl.searchParams.get("outlet") || null;
  const s = await getSession();
  if (!s) return alihkan("/login");
  const ok = s.assignments.some((a) => a.role === role && a.outletId === outletId);
  if (!ok) return alihkan("/pilih-peran");
  await setActive({ role: role!, outletId });
  return alihkan("/dashboard");
}
