// Bantuan route handler saat MATOER_DB=mysql (rute ini 404 bila aplikasi masih memakai Supabase).
import { cookies } from "next/headers";
import { cekSesi } from "../auth";
import { COOKIE_SESI } from "./index";

export const aktif = () => process.env.MATOER_DB === "mysql";
export const tidakAda = () => new Response("Not found", { status: 404 });
export async function uidPermintaan() {
  return cekSesi((await cookies()).get(COOKIE_SESI)?.value);
}
export const namaBerkas = (bagian: string[]) => bagian.map((x) => decodeURIComponent(x)).join("/");
