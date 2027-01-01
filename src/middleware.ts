import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Memperbarui token sesi Supabase di setiap request.
const HALAMAN_KUNCI = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Maintenance — Matoer</title></head><body style="font-family:system-ui;background:#fffaf2;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center"><div style="max-width:420px"><img src="/mascot/maintenance.png" alt="" style="width:100%;max-width:320px"><h1 style="color:#3b2a1f">Sedang maintenance pindah server</h1><p style="color:#57534e">Matoer sedang dipindahkan ke server baru (perkiraan selesai pukul 07.45 WIB). Semua data aman.</p><div style="text-align:left;background:#fff;border:1px solid #e7d8c4;border-radius:12px;padding:14px 16px;margin-top:16px;color:#3b2a1f"><b>Sementara catat transaksi secara manual</b> di kertas/buku: jam, menu &amp; jumlah, total, metode bayar (tunai/QRIS/transfer), dan nama kasir. Simpan catatannya; setelah sistem aktif kembali akan dimasukkan oleh admin lewat Koreksi Penjualan.<br><br>Absen: catat jam datang/pulang, lalu lapor ke admin/HRD.</div><p style="color:#78716c;font-size:14px;margin-top:14px">Muat ulang halaman ini setelah pukul 07.45.</p></div></body></html>`;

export async function middleware(request: NextRequest) {
  // M7 cutover: MATOER_KUNCI_TULIS=1 menghentikan SEMUA halaman & penulisan (POS, absen, API, tugas terjadwal)
  // selama salinan data terakhir, agar tidak ada transaksi/absen yang tertinggal di database lama.
  if (process.env.MATOER_KUNCI_TULIS === "1") {
    const api = request.nextUrl.pathname.startsWith("/api/");
    return api
      ? NextResponse.json({ error: "Sedang pindah server, coba lagi beberapa menit lagi." }, { status: 503, headers: { "retry-after": "600" } })
      : new NextResponse(HALAMAN_KUNCI, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "retry-after": "600", "cache-control": "no-store" } });
  }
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
