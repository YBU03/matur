import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

/** Read before dashboard queries, so a concurrent write is detected by the client. */
export async function sidikDashboard(): Promise<string | null> {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("sidik_dashboard");
  return !error && typeof data === "string" ? data : null;
}
