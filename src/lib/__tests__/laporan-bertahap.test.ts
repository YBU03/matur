import { expect, it } from "vitest";
import { lengkapiRincian } from "../laporan-bertahap";
it("loads every detail beyond 5000 without partial exports and verifies the final revision", async () => {
  const rows = Array.from({ length: 5101 }, (_, i) => ({ id: i }));
  const awal = { rows: rows.slice(0, 100), total: rows.length, sidik: "a" };
  let calls = 0;
  const hasil = await lengkapiRincian(awal, async (offset, limit, sidik) => {
    calls++;
    return {
      rows: rows.slice(offset, offset + limit),
      total: rows.length,
      sidik,
    };
  });
  expect(hasil.rows).toEqual(rows);
  expect(calls).toBe(12);
  await expect(
    lengkapiRincian(awal, async () => {
      throw Error("Koneksi terputus");
    }),
  ).rejects.toThrow("Koneksi terputus");
  expect(awal.rows).toHaveLength(100);
  await expect(
    lengkapiRincian(awal, async () => ({ rows: [], total: 5101, sidik: "a" })),
  ).rejects.toThrow("belum lengkap");
  await expect(
    lengkapiRincian(awal, async () => ({
      rows: [{ id: 1 }],
      total: 5101,
      sidik: "b",
    })),
  ).rejects.toThrow("Data berubah");
  await expect(
    lengkapiRincian({ ...awal, rows }, async () => ({
      rows: [],
      total: 5101,
      sidik: "b",
    })),
  ).rejects.toThrow("Data berubah");
});
it("stops requesting old pages when the user leaves or changes the report period", async () => {
  const controller = new AbortController();
  let calls = 0;
  await expect(
    lengkapiRincian(
      { rows: [], total: 1000, sidik: "a" },
      async () => {
        calls++;
        controller.abort();
        return { rows: [{ id: 1 }], total: 1000, sidik: "a" };
      },
      () => {},
      controller.signal,
    ),
  ).rejects.toThrow("dibatalkan");
  expect(calls).toBe(1);
});
