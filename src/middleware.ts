import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Memperbarui token sesi Supabase di setiap request.
export async function middleware(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-matur-pathname", request.nextUrl.pathname);
  let response = NextResponse.next({ request: { headers: requestHeaders } });
  // MariaDB Hostinger: sesi = cookie acak yang diperiksa di server (getSession), tidak perlu refresh token di sini
  if (process.env.MATOER_DB === "mysql") return response;
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          requestHeaders.set("cookie", request.headers.get("cookie") ?? "");
          response = NextResponse.next({
            request: { headers: requestHeaders },
          });
          list.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );
  // getClaims memverifikasi token secara lokal (tanpa panggilan ke server Auth) dan me-refresh bila kedaluwarsa
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: [
    "/((?!api/versi|api/mode-hemat|api/integrasi/snap-sandbox/|api/integrasi/bni/|_next/static|_next/image|brand|mascot|pdfjs/|manifest.webmanifest|kasir.webmanifest|sw.js|offline.html|menu/|icon.png|apple-icon.png).*)",
  ],
};
