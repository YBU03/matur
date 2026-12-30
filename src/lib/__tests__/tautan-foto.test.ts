import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { tautanFoto } from "../tautan-foto";

function dbPalsu() {
  const createSignedUrls = vi.fn(async (paths: string[]) => ({
    data: paths.map((p) => ({ path: p, signedUrl: `https://x/${p}?t=${Math.random()}`, error: null })),
    error: null,
  }));
  const db = { storage: { from: () => ({ createSignedUrls }) } };
  return { db: db as never, createSignedUrls };
}

describe("tautanFoto", () => {
  it("menandatangani sekaligus lalu memakai ulang dari cache", async () => {
    const { db, createSignedUrls } = dbPalsu();
    const a = await tautanFoto(db, "uji1", ["a.jpg", "b.jpg", "", "a.jpg"]);
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls.mock.calls[0][0]).toEqual(["a.jpg", "b.jpg"]);
    const b = await tautanFoto(db, "uji1", ["a.jpg", "b.jpg"]);
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(b.get("a.jpg")).toBe(a.get("a.jpg"));
  });

  it("hanya meminta path yang belum ada di cache", async () => {
    const { db, createSignedUrls } = dbPalsu();
    await tautanFoto(db, "uji2", ["a.jpg"]);
    await tautanFoto(db, "uji2", ["a.jpg", "c.jpg"]);
    expect(createSignedUrls.mock.calls[1][0]).toEqual(["c.jpg"]);
  });
});
