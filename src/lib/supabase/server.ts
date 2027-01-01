import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { COOKIE_SESI, klienMysql, penyimpanMemori, type Penyimpan } from "../mysql/klien";


/** true bila aplikasi memakai MariaDB/MySQL Hostinger (MATOER_DB=mysql); default Supabase. */
export const pakaiMysql = () => process.env.MATOER_DB === "mysql";

async function infoPermintaan() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined, userAgent: h.get("user-agent") ?? undefined };
}

function buatSupabase(store: Awaited<ReturnType<typeof cookies>>) {
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // dipanggil dari Server Component; middleware yang memperbarui cookie
        }
      },
    },
  });
}
type Klien = ReturnType<typeof buatSupabase>;

export async function supabaseServer(): Promise<Klien> {
  const store = await cookies();
  if (pakaiMysql()) {
    const penyimpan: Penyimpan = {
      baca: () => store.get(COOKIE_SESI)?.value,
      tulis: (token, kedaluwarsa) => {
        try {
          store.set(COOKIE_SESI, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: new Date(kedaluwarsa.replace(" ", "T") + "Z") });
        } catch { /* Server Component tidak boleh menulis cookie */ }
      },
      hapus: () => { try { store.delete(COOKIE_SESI); } catch { /* idem */ } },
    };
    return klienMysql(penyimpan, { info: infoPermintaan }) as unknown as Klien;
  }
  return buatSupabase(store);
}

/** Klien tanpa cookie (sesi hanya di memori), pengganti createClient(url, anon, {persistSession:false}). */
export function klienTerpisah(): Klien {
  if (pakaiMysql()) return klienMysql(penyimpanMemori()) as unknown as Klien;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as Klien;
}
