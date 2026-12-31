// Uji pembanding M4c: kelola_jadwal_harian, laporan_marketing_diskon, analisis_penjualan.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const S1 = "1745cd9f-a156-4571-a6bf-892ea01edb85", S2 = "0d000000-0000-4000-8000-000000000d01";
const J1 = "0d000000-0000-4000-8000-000000000d11", J2 = "0d000000-0000-4000-8000-000000000d12";
const TX1 = "2bd7ca6d-5b9f-4954-a927-84b168b690bf", TX2 = "df3c55dd-1e63-4ca8-9cae-c35a6a1e8886", TX3 = "600151ab-cf3c-4f77-9ad2-67460c5e6372";
const PROMO = "356029f6-75f0-4cfb-8a7e-7ad36d84fa7c";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/promo_internal\.promo/g, "promo_internal__promo").replace(/outlet_ids = '\{([^,]+),([^}]+)\}'/, `outlet_ids = '["$1","$2"]'`)); },
  };
}

d("M4c: jadwal harian & laporan marketing (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("kelola jadwal harian", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const fx = fixture([
      `insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai, min_orang, urutan, aktif) values ('${S2}', '${o1}', 'Pagi', '07:00', '15:00', 1, 1, true)`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status, dibuat_oleh, versi, posisi) values ('${J1}', '${o1}', '${S1}', '${id.kasir1}', '2027-01-05', 'terbit', '${id.owner}', 1, 'bar')`,
      `insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status, dibuat_oleh, versi) values ('${J2}', '${o1}', '${S2}', '${id.barista1}', '2027-01-05', 'draft', '${id.owner}', 3)`,
      `insert into pengajuan_izin(id, outlet_id, pengguna_id, jenis, tanggal, status) values ('0d000000-0000-4000-8000-000000000d21', '${o1}', '${id.kasir1}', 'libur', '2027-01-08', 'disetujui')`,
    ]);
    const jh = (p: unknown) => [`select kelola_jadwal_harian(${lit(p)}::jsonb)`, (k: Konteks) => R.panggilRpc(k, "kelola_jadwal_harian", { p })] as const;
    const ok = { ...fx, harusOk: true, hasil: samarId };
    const base = { outlet_id: o1 };
    await banding("tambah", "hrd", ...jh({ ...base, aksi: "tambah", pengguna_id: id.kasir1, tanggal: "2027-01-06", shift_id: S1, terbit: true }), ok);
    await banding("tambah khusus", "spv", ...jh({ ...base, aksi: "tambah", pengguna_id: id.kasir1, tanggal: "2027-01-06", shift_id: S2, khusus: true, mulai: "09:30", selesai: "17:00" }), ok);
    await banding("tambah ganda", "owner", ...jh({ ...base, aksi: "tambah", pengguna_id: id.kasir1, tanggal: "2027-01-05", shift_id: S1 }), fx);
    await banding("tambah izin", "owner", ...jh({ ...base, aksi: "tambah", pengguna_id: id.kasir1, tanggal: "2027-01-08", shift_id: S1 }), fx);
    await banding("tambah bukan staf", "owner", ...jh({ ...base, aksi: "tambah", pengguna_id: id.finance, tanggal: "2027-01-06", shift_id: S1 }), fx);
    await banding("simpan khusus", "hrd", ...jh({ ...base, aksi: "simpan", id: J1, versi: 1, pengguna_id: id.kasir1, tanggal: "2027-01-05", shift_id: S1, khusus: true, mulai: "10:00", selesai: "18:00" }), ok);
    await banding("simpan versi lama", "hrd", ...jh({ ...base, aksi: "simpan", id: J1, versi: 0, pengguna_id: id.kasir1, tanggal: "2027-01-05", shift_id: S1 }), fx);
    await banding("simpan jam salah", "hrd", ...jh({ ...base, aksi: "simpan", id: J1, pengguna_id: id.kasir1, tanggal: "2027-01-05", shift_id: S1, khusus: true, mulai: "10:00", selesai: "10:00" }), fx);
    await banding("hapus", "owner", ...jh({ ...base, aksi: "hapus", id: J2 }), ok);
    await banding("hapus tanpa id", "owner", ...jh({ ...base, aksi: "hapus" }), fx);
    await banding("tandai", "spv", ...jh({ ...base, aksi: "tandai", pengguna_id: id.barista1, tanggal: "2027-01-05", jenis: "sakit", alasan: "  demam  " }), ok);
    await banding("tandai absen", "owner", ...jh({ ...base, aksi: "tandai", pengguna_id: id.spv, tanggal: "2026-12-26", jenis: "libur" }), fx);
    await banding("tandai jenis", "owner", ...jh({ ...base, aksi: "tandai", pengguna_id: id.barista1, tanggal: "2027-01-05", jenis: "cuti" }), fx);
    await banding("libur masuk", "hrd", ...jh({ ...base, aksi: "libur_masuk", pengguna_id: id.kasir1, tanggal: "2027-01-08", shift_id: S2, terbit: "true" }), ok);
    await banding("libur ganti", "hrd", ...jh({ ...base, aksi: "libur_ganti", id: J2, pengguna_id: id.spv, tanggal: "2027-01-05" }), ok);
    await banding("libur pindah", "owner", ...jh({ ...base, aksi: "libur_pindah", id: J1, pengguna_id: id.kasir1, tanggal: "2027-01-09" }), ok);
    await banding("libur ganti salah", "owner", ...jh({ ...base, aksi: "libur_ganti", id: J1, pengguna_id: id.kasir1, tanggal: "2027-01-07" }), fx);
    await banding("aksi asing", "owner", ...jh({ ...base, aksi: "lain" }), fx);
    await banding("kasir ditolak", "kasir1", ...jh({ ...base, aksi: "hapus", id: J1 }), fx);
  });

  it("laporan marketing diskon & analisis penjualan", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture([
      `update outlet set tampil_dashboard_pos = true`,
      `update transaksi set diskon = 5000, promo_snapshot = '{"id":"${PROMO}","nama":"Promo Uji","diskon":5000,"cakupan":"keranjang","subsidi":true,"nama_subsidi":"Brand A"}' where id = '${TX1}'`,
      `update transaksi set diskon = 3000, promo_snapshot = '{"promo_id":"${PROMO}","nama":"Promo Uji","diskon":2000}', catatan = 'pelanggan tetap' where id = '${TX2}'`,
      `update transaksi set sumber_penjualan = '{"qty":4,"products":"Kopi x4"}', promo_snapshot = '{"id":"lain","nama":"Lain"}' where id = '${TX3}'`,
      `update promo_internal.promo set semua_outlet = false, outlet_ids = '{${o2},${o1}}', mulai = '2026-12-01', selesai = '2026-12-31' where id = '${PROMO}'`,
    ]);
    const ok = { ...fx, harusOk: true };
    const md = (o: unknown, a: unknown, b: unknown) => [`select laporan_marketing_diskon(${lit(o)}::uuid, ${lit(a)}::date, ${lit(b)}::date)`, (k: Konteks) => R.panggilRpc(k, "laporan_marketing_diskon", { o, d: a, s: b })] as const;
    const urutMd = (h: unknown) => (Array.isArray(h) ? [...h].sort((x, y) => (x.waktu < y.waktu ? 1 : x.waktu > y.waktu ? -1 : x.id < y.id ? -1 : 1)).map((x) => ({ ...x, items: [...x.items].sort((p: object, r: object) => (JSON.stringify(p) < JSON.stringify(r) ? -1 : 1)) })) : h);
    await banding("diskon semua", "finance", ...md(null, "2026-11-01", "2026-12-31"), { ...ok, hasil: urutMd });
    await banding("diskon o1", "owner", ...md(o1, "2026-12-30", "2026-12-30"), { ...ok, hasil: urutMd });
    await banding("diskon periode", "owner", ...md(o1, "2025-01-01", "2026-12-31"), fx);
    await banding("diskon marketing", "marketing", ...md(o1, "2026-12-01", "2026-12-31"), fx);
    const ap = (p: unknown) => [`select analisis_penjualan(${lit(p)}::jsonb)`, (k: Konteks) => R.panggilRpc(k, "analisis_penjualan", { p })] as const;
    const urutAp = (h: unknown) => { const x = h as { promo_pilihan?: { outlet_ids?: string[] }[] }; x.promo_pilihan?.forEach((r) => r.outlet_ids?.sort()); return x; };
    const okA = { ...ok, hasil: urutAp };
    await banding("analisis semua", "owner", ...ap({ dari: "2026-12-01", sampai: "2027-01-31" }), okA);
    await banding("analisis jam", "marketing", ...ap({ dari: "2026-12-01", sampai: "2026-12-31", semua_jam: false, jam_mulai: "20:00", jam_selesai: "02:00", hari: [1, 3, 5, 7] }), okA);
    await banding("analisis campaign", "finance", ...ap({ dari: "2026-12-01", sampai: "2026-12-31", outlet: o1, hanya_campaign: true, campaign_ids: [PROMO], kanal: "langsung" }), okA);
    await banding("analisis promo", "hrd", ...ap({ dari: "2026-12-29", sampai: "2026-12-31", promo: PROMO }), okA);
    await banding("analisis halaman 1", "owner", ...ap({ dari: "2026-11-01", sampai: "2026-12-31", halaman: 1 }), okA);
    await banding("analisis hari salah", "owner", ...ap({ dari: "2026-12-01", sampai: "2026-12-31", hari: [0] }), fx);
    await banding("analisis jam sama", "owner", ...ap({ dari: "2026-12-01", sampai: "2026-12-31", semua_jam: false, jam_mulai: "10:00", jam_selesai: "10:00" }), fx);
    await banding("analisis sidik", "owner", ...ap({ dari: "2026-12-01", sampai: "2026-12-31", sidik: "x" }), fx);
    await banding("analisis kasir", "kasir1", ...ap({ dari: "2026-12-01", sampai: "2026-12-31" }), fx);
  });
});
