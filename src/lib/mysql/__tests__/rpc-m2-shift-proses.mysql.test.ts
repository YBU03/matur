// Uji pembanding M2 batch K: proses alur shift (mulai/serah/tutup/draft/lanjut + PIN outlet) dan laporan shift.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";
import { jsonbTeks, sha256 } from "../rpc/umum";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 240000;
const PIN_HASH = "$2a$06$Uy5iTlOoP.wvZ.r9sFIsceMVNts7ZEPClG6NkoeCUh2twCIgl0vLa"; // PIN uji 246810
const SH = "0d000000-0000-4000-8000-0000000000f1", R0 = "0d000000-0000-4000-8000-0000000000f2", R1 = "0d000000-0000-4000-8000-0000000000f3";
type Siap = [string, string, unknown[]?];
const siap = (...x: Siap[]) => ({ pg: x.map((s) => s[0]).join(";\n"), my: async (c: PoolConnection) => { for (const [, m, p] of x) await c.query(m, p ?? []); } });

d("M2 batch K: proses & laporan alur shift (PG vs MySQL)", async () => {
  const SP = await import("../rpc/pos-shift-proses");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];

  it("proses_alur_shift_pos", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0].id as string;
    const dev = (await baris("SELECT d.id FROM pos_perangkat d JOIN matur_internal__pos_perangkat_rahasia r ON r.perangkat_id = d.id WHERE d.outlet_id = ? AND r.hash = ?", [o1, sha256("rahasia-uji")]))[0].id as string;
    const tarik: Siap = ["update matur_internal.pos_izin set ditarik_at = '2026-12-01 00:00:00+00' where ditarik_at is null", "UPDATE matur_internal__pos_izin SET ditarik_at = '2026-12-01 00:00:00' WHERE ditarik_at IS NULL"];
    const aktif: Siap = [`update pos_kas_internal.aturan_shift set aktif = true, diubah_at = '2026-12-01 00:00:00+00', pin_hash = '${PIN_HASH}' where outlet_id = '${o1}'`,
      `UPDATE pos_kas_internal__aturan_shift SET aktif = TRUE, diubah_at = '2026-12-01 00:00:00', pin_hash = '${PIN_HASH}' WHERE outlet_id = '${o1}'`];
    const shift = (hash: string | null = null): Siap => [`insert into pos_kas_internal.shift_baru(id, sesi_id, pic_id, nama, label, mulai_at, awal, request_id, request_hash) values ('${SH}', '${sesi}', '${id.kasir1}', 'Kasir Satu', 'Pengganti', '2026-12-30 23:30:00+00', 100000, '${R0}', ${lit(hash)})`,
      "INSERT INTO pos_kas_internal__shift_baru (id, sesi_id, pic_id, nama, label, mulai_at, awal, request_id, request_hash) VALUES (?, ?, ?, 'Kasir Satu', 'Pengganti', '2026-12-30 23:30:00', 100000, ?, ?)", [SH, sesi, id.kasir1, R0, hash]];
    const unlock: Siap = [`insert into pos_kas_internal.shift_unlock values ('${dev}', '${sesi}', '${sha256("token-uji")}')`, "INSERT INTO pos_kas_internal__shift_unlock VALUES (?, ?, ?)", [dev, sesi, sha256("token-uji")]];
    const pr = (p: object, token: string | null = "token-uji") => [`select proses_alur_shift_pos('${o1}', 'rahasia-uji', ${lit(token)}, ${lit(p)})`,
      (k: Konteks) => SP.prosesAlurShiftPos(k, { p_outlet: o1, p_device: "rahasia-uji", p_token: token, p: p as never })] as const;
    const o = { abaikan: ["matur_internal__pos_izin.katalog"], hasil: samarId };
    const mulai = { request_id: R1, aksi: "mulai", pin: "246810", pic_id: id.kasir1, alasan: " ganti jadwal ", modal: 150000, laporan: { stok: "aman", non_tunai_aktual: "0" } };
    await banding("mulai", "tablet", ...pr(mulai), { ...o, ...siap(tarik, aktif), harusOk: true });
    await banding("mulai PIN salah", "tablet", ...pr({ ...mulai, pin: "000000" }), { ...o, ...siap(tarik, aktif) });
    await banding("mulai tanpa alasan", "tablet", ...pr({ ...mulai, alasan: " " }), { ...o, ...siap(tarik, aktif) });
    await banding("mulai staf luar", "tablet", ...pr({ ...mulai, pic_id: id.kasir2 }), { ...o, ...siap(tarik, aktif) });
    await banding("mulai modal kosong", "tablet", ...pr({ ...mulai, modal: null }), { ...o, ...siap(tarik, aktif) });
    await banding("alur belum aktif", "tablet", ...pr(mulai), { ...o, ...siap(tarik) });
    await banding("tanpa request", "tablet", ...pr({ ...mulai, request_id: null }), { ...o, ...siap(tarik, aktif) });
    await banding("request bukan uuid", "tablet", ...pr({ ...mulai, request_id: "abc" }), { ...o, ...siap(tarik, aktif) });
    await banding("laporan array", "tablet", ...pr({ ...mulai, laporan: [1] }), { ...o, ...siap(tarik, aktif) });
    await banding("laporan skalar", "tablet", ...pr({ ...mulai, laporan: "x" }), { ...o, ...siap(tarik, aktif) });
    await banding("non tunai negatif", "tablet", ...pr({ ...mulai, laporan: { non_tunai_aktual: -1 } }), { ...o, ...siap(tarik, aktif) });
    await banding("aksi salah", "tablet", ...pr({ ...mulai, aksi: "lompat" }), { ...o, ...siap(tarik, aktif) });
    await banding("perangkat salah", "kasir1", ...pr(mulai), { ...o, ...siap(tarik, aktif) });
    const dasar = { request_id: R1, shift_id: SH, laporan: { stok: "cup habis", barang: "-", order: "x".repeat(7000) } };
    await banding("draft", "tablet", ...pr({ ...dasar, aksi: "draft" }), { ...o, ...siap(tarik, aktif, shift(), unlock), harusOk: true });
    await banding("draft terkunci", "tablet", ...pr({ ...dasar, aksi: "draft" }), { ...o, ...siap(tarik, aktif, shift()) });
    await banding("shift berubah", "tablet", ...pr({ ...dasar, shift_id: R1, aksi: "draft" }), { ...o, ...siap(tarik, aktif, shift(), unlock) });
    await banding("mulai saat ada shift", "tablet", ...pr({ ...mulai, shift_id: SH }), { ...o, ...siap(tarik, aktif, shift(), unlock) });
    await banding("lanjut", "tablet", ...pr({ ...dasar, aksi: "lanjut", pin: "246810" }), { ...o, ...siap(tarik, aktif, shift()), harusOk: true });
    const serah = { ...dasar, aksi: "serah", pin: "246810", pic_id: id.spv, alasan: "tukar", aktual: 100000 };
    await banding("serah", "tablet", ...pr(serah), { ...o, ...siap(tarik, aktif, shift(), unlock), harusOk: true });
    await banding("serah selisih tanpa catatan", "tablet", ...pr({ ...serah, aktual: 90000 }), { ...o, ...siap(tarik, aktif, shift(), unlock) });
    await banding("serah selisih dengan catatan", "tablet", ...pr({ ...serah, aktual: 90000, catatan: "kurang kembalian" }), { ...o, ...siap(tarik, aktif, shift(), unlock), harusOk: true });
    await banding("tutup", "tablet", ...pr({ ...dasar, aksi: "tutup", aktual: 100000, pending: ["0d000000-0000-4000-8000-0000000000f9"] }), { ...o, ...siap(tarik, aktif, shift(), unlock), harusOk: true });
    await banding("tutup pending objek", "tablet", ...pr({ ...dasar, aksi: "tutup", aktual: 100000, pending: { a: 1 } }), { ...o, ...siap(tarik, aktif, shift(), unlock) });
    // retry permintaan yang sama (hash tanpa PIN) dan pemakaian ulang identitas untuk data lain
    const ulang = { request_id: R0, aksi: "mulai", pin: "246810", pic_id: id.kasir1, modal: 100000 };
    const { pin: _p, ...tanpaPin } = ulang;
    await banding("retry mulai", "tablet", ...pr(ulang), { ...o, ...siap(tarik, aktif, shift(sha256(jsonbTeks(tanpaPin)))), harusOk: true });
    await banding("retry data lain", "tablet", ...pr({ ...ulang, modal: 1 }), { ...o, ...siap(tarik, aktif, shift(sha256(jsonbTeks(tanpaPin))))});
  });

  it("laporan_alur_shift_pos", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NOT NULL ORDER BY dibuka_at DESC LIMIT 1", [o1]))[0].id as string;
    const lp = (o: string, s: string, dev: string | null = null) => [`select laporan_alur_shift_pos('${o}', ${lit(dev)}, '${s}')`,
      (k: Konteks) => SP.laporanAlurShiftPos(k, { p_outlet: o, p_device: dev, p_sesi: s })] as const;
    for (const s of (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? ORDER BY dibuka_at DESC LIMIT 3", [o1]))) await banding(`laporan ${s.id}`, "kasir1", ...lp(o1, s.id as string), { harusOk: true });
    await banding("laporan admin", "adminpusat", ...lp(o1, sesi), { harusOk: true });
    await banding("laporan tablet", "tablet", ...lp(o1, sesi, "rahasia-uji"), { harusOk: true });
    await banding("laporan mitra", "mitra", ...lp(o1, sesi));
    await banding("laporan sesi outlet lain", "adminpusat", ...lp(o2, sesi));
  });
});
