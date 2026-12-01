import { it, expect, vi } from "vitest";
import { kirimCheckout, checkoutSedangDikirim } from "@/lib/pos-offline";
import type { Checkout } from "@/lib/pos-actions";
it("marks a live checkout across network and JSON response, releasing the guard on success or failure", async () => {
  let done!: (r: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        done = resolve;
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    const c = { client_id: "stable-id" } as Checkout;
    const request = kirimCheckout(c);
    expect(checkoutSedangDikirim(c.client_id)).toBe(true);
    done(new Response(JSON.stringify({ receipt: { id: "saved" } })));
    expect((await request).receipt?.id).toBe("saved");
    expect(checkoutSedangDikirim(c.client_id)).toBe(false);
    fetcher.mockRejectedValueOnce(new TypeError("network"));
    await expect(kirimCheckout(c)).rejects.toThrow("network");
    expect(checkoutSedangDikirim(c.client_id)).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
