import { afterEach, expect, it, vi } from "vitest";
import { pantauPerubahan } from "../pemantau-perubahan";
afterEach(() => vi.useRealTimers());
it("unchanged/hidden/offline dashboards do not refresh; changed revisions coalesce and resume", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-02T00:00:00Z"));
  let aktif = true,
    nilai = "a";
  const baca = vi.fn(async () => nilai),
    segarkan = vi.fn();
  const p = pantauPerubahan({ awal: "a", aktif: () => aktif, baca, segarkan });
  await p.periksa();
  await vi.advanceTimersByTimeAsync(60000);
  expect(segarkan).not.toHaveBeenCalled();
  nilai = "b";
  await Promise.all([p.periksa(), p.periksa()]);
  aktif = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(segarkan).not.toHaveBeenCalled();
  const calls = baca.mock.calls.length;
  await p.periksa();
  expect(baca).toHaveBeenCalledTimes(calls);
  aktif = true;
  await p.periksa();
  await vi.advanceTimersByTimeAsync(400);
  expect(segarkan).toHaveBeenCalledTimes(1);
  nilai = "c";
  await p.periksa();
  nilai = "d";
  await p.periksa();
  await vi.advanceTimersByTimeAsync(5000);
  expect(segarkan).toHaveBeenCalledTimes(2);
  p.tutup();
  nilai = "e";
  await p.periksa();
  await vi.advanceTimersByTimeAsync(60000);
  expect(segarkan).toHaveBeenCalledTimes(2);
});
it("failed fingerprint reads retain data and retry without an expensive refresh", async () => {
  vi.useFakeTimers();
  const segarkan = vi.fn();
  let gagal = true;
  const p = pantauPerubahan({
    awal: "a",
    aktif: () => true,
    segarkan,
    baca: async () => {
      if (gagal) throw Error("offline");
      return "b";
    },
  });
  await p.periksa();
  await vi.advanceTimersByTimeAsync(1000);
  expect(segarkan).not.toHaveBeenCalled();
  gagal = false;
  await p.periksa();
  await vi.advanceTimersByTimeAsync(5000);
  expect(segarkan).toHaveBeenCalledTimes(1);
  p.tutup();
});
