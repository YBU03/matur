// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { kompresFotoAbsen, TARGET_FOTO_ABSEN } from "../kompres-foto-absen";
afterEach(() => vi.restoreAllMocks());
function encoder(size: (width: number, quality: number) => number | null) {
  const draws: unknown[][] = [];
  const qualities: number[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: (...args: unknown[]) => draws.push(args) }) as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    callback,
    type,
    quality,
  ) {
    expect(type).toBe("image/jpeg");
    qualities.push(quality!);
    const bytes = size(this.width, quality!);
    callback(
      bytes === null
        ? null
        : new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }),
    );
  });
  return { draws, qualities };
}
const source = (n = 960) => {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  return c;
};
it("keeps high quality when already small and never enlarges small photos", async () => {
  const e = encoder(() => 90000);
  const result = await kompresFotoAbsen(source(480));
  expect(result).toMatchObject({ lebar: 480, tinggi: 480, sesuaiTarget: true });
  expect(e.qualities).toEqual([0.84]);
});
it("adapts quality then resolution from the original pixels without repeatedly decoding JPEG", async () => {
  const e = encoder((w, q) => (w === 800 && q === 0.78 ? 200000 : 400000));
  const original = source();
  const r = await kompresFotoAbsen(original);
  expect(r).toMatchObject({ lebar: 800, sesuaiTarget: true });
  expect(r.blob.size).toBeLessThanOrEqual(TARGET_FOTO_ABSEN);
  expect(e.qualities).toEqual([0.84, 0.78, 0.72, 0.84, 0.78]);
  expect(e.draws.every((args) => args[0] === original)).toBe(true);
});
it("preserves minimum quality and dimensions rather than forcing a blurry file to the target", async () => {
  const e = encoder((w) => w * 500);
  const r = await kompresFotoAbsen(source());
  expect(r).toMatchObject({ lebar: 720, tinggi: 720, sesuaiTarget: false });
  expect(Math.min(...e.qualities)).toBe(0.72);
});
it("rejects failed encoding and missing camera pixels instead of submitting an empty photo", async () => {
  encoder(() => null);
  await expect(kompresFotoAbsen(source())).rejects.toThrow("ambil ulang");
  await expect(kompresFotoAbsen(source(0))).rejects.toThrow("belum siap");
});
