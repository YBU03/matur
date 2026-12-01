import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
const code = readFileSync(
  "supabase/functions/retensi-foto-absen/index.js",
  "utf8",
);
const secret = "a".repeat(64);
function worker(mode: "ok" | "deny" | "storage-fail" = "ok") {
  let handler!: (req: Request) => Promise<Response>;
  let scans = 0;
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    const body = JSON.parse(options.body as string);
    if (url.includes("antrean_foto_absen_bersih")) {
      if (mode === "deny") return new Response("", { status: 403 });
      return Response.json(scans++ === 0 ? ["old"] : []);
    }
    if (url.includes("foto_absen_siapkan_hapus"))
      return Response.json({ id: "batch", files: [{ path: "old" }] });
    if (url.includes("/storage/v1/object/")) {
      expect(url).toBe("https://example.supabase.co/storage/v1/object/absensi");
      expect(body.prefixes).toEqual(["old"]);
      return Response.json([], { status: mode === "storage-fail" ? 500 : 200 });
    }
    return Response.json(null);
  });
  new Function("Deno", "fetch", code)(
    {
      env: {
        get: (key: string) =>
          key === "SUPABASE_URL"
            ? "https://example.supabase.co"
            : "service-test",
      },
      serve: (fn: typeof handler) => (handler = fn),
    },
    fetch,
  );
  return { handler, fetch };
}
const request = (dry?: boolean, key = secret) =>
  new Request("https://example.test", {
    method: "POST",
    headers: { "x-cleanup-secret": key, "Content-Type": "application/json" },
    body: JSON.stringify(dry === undefined ? {} : { dry_run: dry }),
  });
it("requires secret and database authorization before any deletion", async () => {
  const a = worker();
  expect((await a.handler(request(false, ""))).status).toBe(401);
  expect(a.fetch).not.toHaveBeenCalled();
  const b = worker("deny");
  expect((await b.handler(request(false))).status).toBe(403);
  expect(b.fetch).toHaveBeenCalledTimes(1);
});
it("defaults to dry-run and does not delete or create deletion jobs", async () => {
  const w = worker();
  expect(await (await w.handler(request())).json()).toEqual({
    dry_run: true,
    eligible_batch: 1,
  });
  expect(w.fetch).toHaveBeenCalledTimes(1);
});
it("deletes only approved attendance paths through Storage API and records success", async () => {
  const w = worker();
  expect(await (await w.handler(request(false))).json()).toMatchObject({
    removed: 1,
  });
  const finish = w.fetch.mock.calls.find(([u]) => u.includes("selesaikan"));
  expect(JSON.parse(finish![1].body as string).p_berhasil).toBe(true);
});
it("records failed storage deletion and stops without reporting success", async () => {
  const w = worker("storage-fail");
  const result = await w.handler(request(false));
  expect(result.status).toBe(500);
  expect(await result.json()).toMatchObject({ removed: 0 });
  const finish = w.fetch.mock.calls.find(([u]) => u.includes("selesaikan"));
  expect(JSON.parse(finish![1].body as string).p_berhasil).toBe(false);
});
