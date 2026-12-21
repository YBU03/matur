// Versi build yang sedang berjalan di server; ringan (tanpa DB/sesi).
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(
    { v: process.env.NEXT_PUBLIC_VERSI ?? "" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
