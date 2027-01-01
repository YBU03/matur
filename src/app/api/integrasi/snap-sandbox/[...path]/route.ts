import { readSnapBody } from "../../../../../../supabase/functions/_shared/snap-sandbox";
import { corsSnap, SNAP_TERUSKAN } from "@/lib/snap-cors";
export const dynamic = "force-dynamic";

const PATHS = ["/v1.0/access-token/b2b", "/v1.0/qr/qr-mpm-notify", "/public-key", "/bni/v1.0/qr/qr-mpm-notify"];
const TERUSKAN = SNAP_TERUSKAN;

const jalur = async (params: Promise<{ path: string[] }>) => "/" + (await params).path.join("/");

async function proxy(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const cors = corsSnap(req.headers.get("origin"));
  const path = await jalur(params);
  if (!PATHS.includes(path)) return Response.json({ error: "Not found" }, { status: 404, headers: cors });
  if (process.env.MATOER_DB === "mysql") return snapLokal(req, path, cors);
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return Response.json({ error: "Sandbox unavailable" }, { status: 503, headers: cors });
  let raw: string | undefined;
  if (req.method === "POST")
    try {
      raw = await readSnapBody(req);
    } catch {
      return Response.json({ error: "Body invalid or too large" }, { status: 413, headers: cors });
    }
  const headers = new Headers();
  for (const k of TERUSKAN) {
    const v = req.headers.get(k);
    if (v) headers.set(k, v);
  }
  try {
    const r = await fetch(base + "/functions/v1/matoer-snap-sandbox" + path, { method: req.method, headers, body: raw, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000) });
    return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors } });
  } catch {
    return Response.json({ error: "Sandbox temporarily unavailable" }, { status: 503, headers: { "Cache-Control": "no-store", ...cors } });
  }
}

// Preflight browser (Client Simulator ASPI): tidak meneruskan apa pun ke Edge.
async function preflight(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const cors = corsSnap(req.headers.get("origin"));
  if (!PATHS.includes(await jalur(params)) || !Object.keys(cors).length) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: cors });
}

export const GET = proxy;
export const POST = proxy;
export const OPTIONS = preflight;

/** Mode MariaDB: jalur publik fungsi Edge matoer-snap-sandbox dijalankan di proses Next.js (RPC layanan lokal). */
async function snapLokal(req: Request, path: string, cors: Record<string, string>) {
  const { handleSnap } = await import("../../../../../../supabase/functions/_shared/snap-sandbox");
  const { rpcLayanan } = await import("@/lib/mysql/tugas");
  const service = (action: string, data: Record<string, unknown> = {}) => rpcLayanan("snap_sandbox_service", { p_action: action, p_data: data });
  const keluar = async (r: Response) => {
    const h = new Headers(r.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(await r.text(), { status: r.status, headers: h });
  };
  if (path === "/bni/v1.0/qr/qr-mpm-notify") {
    const balas = (st: number, code: string, msg: string) => Response.json({ responseCode: code, responseMessage: msg }, { status: st, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...cors } });
    try {
      if (req.method !== "POST") return balas(405, "4055200", "Method not allowed");
      if (!(await service("limit", { key: "bni-notif" }))) return balas(429, "4295200", "Too many requests");
      let b: Record<string, unknown>;
      try { b = JSON.parse(await readSnapBody(req)); } catch { return balas(400, "4005201", "Invalid JSON"); }
      const wajib = ["x-timestamp", "x-signature", "x-external-id", "channel-id", "x-partner-id", "authorization"];
      const ai = (b?.additionalInfo ?? {}) as Record<string, unknown>;
      const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(b)))).toString("hex");
      await rpcLayanan("snap_bni_notif_service", { p_data: { external_id: req.headers.get("x-external-id"), reference_no: b?.originalReferenceNo, partner_reference_no: b?.originalPartnerReferenceNo,
        status: b?.latestTransactionStatus, status_desc: b?.transactionStatusDesc, amount: (b?.amount as Record<string, unknown> | undefined)?.value, bill_number: ai.billNumber,
        header_lengkap: wajib.every((h) => req.headers.get(h)), body_hash: hash } });
      return balas(200, "2005200", "Successful");
    } catch { return balas(500, "5005200", "General error"); }
  }
  try {
    return await keluar(await handleSnap(req, path, { config: () => service("config") as never, limit: (key: string) => service("limit", { key }) as never, receive: (d: unknown) => service("receive", d as Record<string, unknown>) as never }));
  } catch {
    return Response.json({ error: "Sandbox unavailable" }, { status: 503, headers: cors });
  }
}
