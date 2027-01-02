// Uji port pg_cron pengingat-shift & notif-stok terhadap sandbox MariaDB (push dimock).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const terkirim: { endpoint: string; judul: string; isi: string; url: string }[][] = [];
vi.mock("../../push-kirim", () => ({ kirimPesanPush: async (p: { endpoint: string; judul: string; isi: string; url: string }[]) => { terkirim.push(p); return { terkirim: p.length, mati: [] }; } }));

const O1 = "51298699-6646-46a0-b2c8-c2fd432a5d13", KASIR = "3f2d2cd8-cb84-4de6-9c98-1ec1b52b52a7", SPV = "42a06cce-88ba-4cd1-9ada-e67135a55efb", ADMIN = "26b9a55c-d8b8-44cf-9479-9135de1b940f";
const SHIFT = "0e000000-0000-4000-8000-00000000a001", JADWAL = "0e000000-0000-4000-8000-00000000a002", BAHAN = "47aa9243-c155-4674-8769-5f76de4c6b4a";

d("tugas notifikasi terjadwal", () => {
  let q: (s: string, a?: unknown[]) => Promise<unknown>;
  let db: typeof import("../db");
  let minLama = 0;
  beforeAll(async () => {
    process.env.MYSQL_URL = URL_UJI;
    db = await import("../db");
    q = (s, a = []) => db.ambilPool().query(s, a).then((r) => r[0]);
    const wib = new Date(Date.now() + 7 * 3600e3 + 30 * 60e3);
    const tgl = wib.toISOString().slice(0, 10), jam = wib.toISOString().slice(11, 19);
    await q("INSERT INTO shift_outlet (id, outlet_id, nama, jam_mulai, jam_selesai) VALUES (?, ?, 'Uji Notif', ?, '23:59:00')", [SHIFT, O1, jam]);
    await q("INSERT INTO jadwal_shift (id, outlet_id, shift_id, pengguna_id, tanggal, status) VALUES (?, ?, ?, ?, ?, 'terbit')", [JADWAL, O1, SHIFT, KASIR, tgl]);
    minLama = Number(((await q("SELECT stok_min FROM bahan WHERE id = ?", [BAHAN])) as { stok_min: string }[])[0].stok_min);
    await q("UPDATE bahan SET stok_min = 5000 WHERE id = ?", [BAHAN]);
    await q("DELETE FROM notif_stok WHERE bahan_id = ?", [BAHAN]);
  });
  afterAll(async () => {
    await q("DELETE FROM pengingat_terkirim WHERE jadwal_id = ?", [JADWAL]);
    await q("DELETE FROM jadwal_shift WHERE id = ?", [JADWAL]);
    await q("DELETE FROM shift_outlet WHERE id = ?", [SHIFT]);
    await q("UPDATE bahan SET stok_min = ? WHERE id = ?", [minLama, BAHAN]);
    await q("DELETE FROM notif_stok WHERE bahan_id = ?", [BAHAN]);
    await db.tutupPool();
  });

  it("pengingat shift: sekali per jadwal, hanya pemilik jadwal", async () => {
    const { kirimPengingatShift } = await import("../notif-terjadwal");
    const n = await kirimPengingatShift();
    const kasirEp = ((await q("SELECT endpoint FROM push_langganan WHERE pengguna_id = ?", [KASIR])) as { endpoint: string }[]).map((x) => x.endpoint);
    expect(n).toBe(kasirEp.length);
    const p = terkirim.at(-1)!;
    expect(p.map((x) => x.endpoint).sort()).toEqual(kasirEp.sort());
    expect(p[0].judul).toBe("Shift Uji Notif sebentar lagi");
    expect(p[0].isi).toMatch(/mulai pukul \d\d:\d\d \((29|30|31) menit lagi\)\. Jangan lupa absen ya!$/);
    expect(await kirimPengingatShift()).toBe(0);
  });

  it("stok menipis: penerima admin global + SPV outlet, jeda 12 jam", async () => {
    const { kirimNotifStok } = await import("../notif-terjadwal");
    const jam = (new Date().getUTCHours() + 7) % 24;
    const n = await kirimNotifStok();
    if (jam < 7 || jam > 21) { expect(n).toBe(0); return; }
    expect(n).toBeGreaterThan(0);
    const p = terkirim.at(-1)!.filter((x) => x.url === `/stok-realtime?lokasi=${O1}`);
    const ep = ((await q("SELECT endpoint FROM push_langganan WHERE pengguna_id IN (?, ?)", [SPV, ADMIN])) as { endpoint: string }[]).map((x) => x.endpoint);
    expect(p.map((x) => x.endpoint).sort()).toEqual(ep.sort());
    expect(p[0].judul).toMatch(/^⚠ Stok menipis · /);
    expect(p[0].isi).toContain("Bahan 3 sisa");
    expect(await kirimNotifStok()).toBe(0);
  });
});
