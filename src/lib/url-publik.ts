import { NextResponse, type NextRequest } from "next/server";

// Di Hostinger (Next standalone di balik proksi), req.url berisi alamat internal server
// (mis. https://0.0.0.0:3000). Jangan bentuk URL absolut dari req.url: pakai pengalihan relatif
// dan host dari header proksi.

/** Pengalihan 307 dengan Location relatif — browser memakai domain yang sedang dibuka. */
export function alihkan(path: string) {
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}

/** Host publik permintaan (x-forwarded-host bila ada, lalu host). */
export function hostPublik(h: Headers): string[] {
  return [h.get("x-forwarded-host"), h.get("host")]
    .flatMap((v) => (v ? v.split(",") : []))
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

/** Permintaan berasal dari situs yang sama (header Origin cocok dengan host publik). */
export function asalSama(req: NextRequest): boolean {
  // Browser modern menandai sendiri permintaan dari situs yang sama.
  if (req.headers.get("sec-fetch-site") === "same-origin") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  return hostPublik(req.headers).includes(host) || host === new URL(req.url).host.toLowerCase();
}
