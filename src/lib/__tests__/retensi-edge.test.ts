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
            : key === "SUPABASE_ANON_KEY"
              ? "anon-test"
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
it("prepares manual deletion as the signed-in Admin and deletes only returned paths as worker", async () => {
  let handler!: (req: Request) => Promise<Response>;
  const calls: { url: string; options: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    calls.push({ url, options });
    if (url.includes("foto_absen_siapkan_hapus"))
      return Response.json({ id: "manual-job", files: [{ path: "safe/path.jpg" }] });
    if (url.includes("/storage/v1/object/")) {
      expect((options.headers as Record<string, string>).Authorization).toBe("Bearer service-test");
      expect(JSON.parse(options.body as string).prefixes).toEqual(["safe/path.jpg"]);
      return Response.json([]);
    }
    if (url.includes("foto_absen_selesaikan_hapus")) return new Response(null, { status: 204 });
    throw new Error("Unexpected URL");
  });
  new Function("Deno", "fetch", code)(
    {
      env: { get: (key: string) => key === "SUPABASE_URL" ? "https://example.supabase.co" : key === "SUPABASE_ANON_KEY" ? "anon-test" : "service-test" },
      serve: (fn: typeof handler) => (handler = fn),
    },
    fetch,
  );
  const response = await handler(new Request("https://example.test", {
    method: "POST",
    headers: { Authorization: "Bearer user-test", "Content-Type": "application/json" },
    body: JSON.stringify({ manual_paths: ["safe/path.jpg"] }),
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ removed: 1 });
  const prepare = calls.find((c) => c.url.includes("foto_absen_siapkan_hapus"))!;
  expect((prepare.options.headers as Record<string, string>)).toMatchObject({ apikey: "anon-test", Authorization: "Bearer user-test" });
  const finish = calls.find((c) => c.url.includes("foto_absen_selesaikan_hapus"))!;
  expect((finish.options.headers as Record<string, string>).Authorization).toBe("Bearer user-test");
});
