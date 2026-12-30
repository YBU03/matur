// Uji pembanding M2 batch G: alur shift POS — panel, status POS tim, riwayat, tutup kas outlet.
// resep_hash katalog sengaja berbeda (lihat katalogPos) → kolom pos_izin.katalog diabaikan & hash disamarkan.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 180000;
const siap = (...x: [string, string][]) => ({ pg: x.map((s) => s[0]).join(";\n"), my: async (c: PoolConnection) => { for (const [, m] of x) await c.query(m); } });
const ABAIKAN = ["matur_internal__pos_izin.katalog"];
const samarKatalog = (h: unknown) => samarId(JSON.parse(JSON.stringify(h ?? null).replace(/"resep_hash":"[0-9a-f]+"/g, '"resep_hash":"<HASH>"')));

d("M2 batch G: alur shift POS (PG vs MySQL)", async () => {
  const SH = await import("../rpc/pos-shift");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];

  it("panel_alur_shift_pos", { timeout: T }, async () => {
    for (const s of ["owner", "hrd", "gudang", "adminpusat", "kasir1"]) await u.banding(`panel ${s}`, s, "select panel_alur_shift_pos()", (k: Konteks) => SH.panelAlurShiftPos(k));
  });

  it("status_pos_tim", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL AND pos_tim", [o1]))[0].id as string;
    const tarik: [string, string] = [`update matur_internal.pos_izin set ditarik_at = '2026-12-01 00:00:00+00' where ditarik_at is null`, "UPDATE matur_internal__pos_izin SET ditarik_at = '2026-12-01 00:00:00' WHERE ditarik_at IS NULL"];
    const alur: [string, string] = [`update pos_kas_internal.aturan_shift set aktif = true, diubah_at = '2020-01-01 00:00:00+00' where outlet_id = '${o1}'`, `UPDATE pos_kas_internal__aturan_shift SET aktif = TRUE, diubah_at = '2020-01-01 00:00:00' WHERE outlet_id = '${o1}'`];
    const SB = "0d000000-0000-4000-8000-0000000000b1";
    const shift: [string, string] = [`insert into pos_kas_internal.shift_baru(id, sesi_id, pic_id, nama, label, mulai_at, awal, request_id, tim) values ('${SB}', '${sesi}', '${id.kasir1}', 'Kasir Satu', 'Pagi', '2026-12-01 00:00:00+00', 50000, '0d000000-0000-4000-8000-0000000000b2', '[{"id":"x"}]')`,
      `INSERT INTO pos_kas_internal__shift_baru (id, sesi_id, pic_id, nama, label, mulai_at, awal, request_id, tim) VALUES ('${SB}', '${sesi}', '${id.kasir1}', 'Kasir Satu', 'Pagi', '2026-12-01 00:00:00', 50000, '0d000000-0000-4000-8000-0000000000b2', '[{"id":"x"}]')`];
    const buka: [string, string] = [`insert into pos_kas_internal.shift_unlock(perangkat_id, sesi_id, token_hash) select d.id, '${sesi}', encode(extensions.digest('token-uji', 'sha256'), 'hex') from pos_perangkat d join matur_internal.pos_perangkat_rahasia h on h.perangkat_id = d.id where h.hash = encode(extensions.digest('rahasia-uji', 'sha256'), 'hex')`,
      `INSERT INTO pos_kas_internal__shift_unlock (perangkat_id, sesi_id, token_hash) SELECT d.id, '${sesi}', SHA2('token-uji', 256) FROM pos_perangkat d JOIN matur_internal__pos_perangkat_rahasia h ON h.perangkat_id = d.id WHERE h.hash = SHA2('rahasia-uji', 256)`];
    const st = (dev: string | null, tok: string | null) => [`select status_pos_tim('${o1}', ${lit(dev)}, ${lit(tok)}, false)`,
      (k: Konteks) => SH.statusPosTim(k, { p_outlet: o1, p_device: dev, p_token: tok, p_perbarui: false })] as const;
    const o = { abaikan: ABAIKAN, hasil: samarKatalog };
    await banding("status langsung (izin baru)", "tablet", ...st("rahasia-uji", "token-uji"), { ...o, ...siap(tarik), harusOk: true });
    // Izin lama hasil salinan PG tidak dipakai ulang di MySQL (resep_hash beda) → izin terbit ulang; disengaja (lihat katalogPos), tidak dibandingkan.
    await banding("status alur shift aktif tanpa shift", "tablet", ...st("rahasia-uji", "token-uji"), { ...o, ...siap(tarik, alur), harusOk: true });
    await banding("status shift berjalan (terkunci)", "tablet", ...st("rahasia-uji", null), { ...o, ...siap(tarik, shift), harusOk: true });
    await banding("status shift berjalan (terbuka)", "tablet", ...st("rahasia-uji", "token-uji"), { ...o, ...siap(tarik, alur, shift, buka), harusOk: true });
    await banding("status rahasia salah", "tablet", ...st("salah", null), o);
    await banding("status bukan tablet", "kasir1", ...st("rahasia-uji", null), o);
  });

  it("riwayat_alur_shift_pos", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const rw = (o: string, dev: string | null) => [`select riwayat_alur_shift_pos('${o}', ${lit(dev)})`, (k: Konteks) => SH.riwayatAlurShiftPos(k, { p_outlet: o, p_device: dev })] as const;
    await banding("riwayat tablet", "tablet", ...rw(o1, "rahasia-uji"), { harusOk: true });
    await banding("riwayat kasir", "kasir1", ...rw(o1, null), { harusOk: true });
    await banding("riwayat owner", "owner", ...rw(o2, null), { harusOk: true });
    await banding("riwayat kasir lain", "kasir2", ...rw(o1, null));
  });

  it("tutup_kas_outlet", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL AND pos_tim", [o1]))[0].id as string;
    const tutup = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NOT NULL LIMIT 1", [o1]))[0].id as string;
    const ada = (await baris("SELECT client_id FROM transaksi WHERE client_id IS NOT NULL LIMIT 1"))[0]?.client_id as string | undefined;
    const tk = (s: string, dev: string | null, aktual: number | null, pending: string[] | null) => [
      `select tutup_kas_outlet('${s}', ${lit(dev)}, null, null, ${aktual ?? "null"}, 'tutup harian', ${pending == null ? "null" : `array[${pending.map((x) => `'${x}'`).join(",")}]::uuid[]`})`,
      (k: Konteks) => SH.tutupKasOutlet(k, { p_sesi: s, p_device: dev, p_aktual: aktual, p_catatan: "tutup harian", p_pending: pending })] as const;
    const p1 = "0d000000-0000-4000-8000-0000000000a7", p2 = "0d000000-0000-4000-8000-0000000000a8";
    await banding("tutup tanpa antrean", "tablet", ...tk(sesi, "rahasia-uji", 120000, null), { harusOk: true });
    await banding("tutup dengan antrean", "tablet", ...tk(sesi, "rahasia-uji", 0, ada ? [p1, p2, ada] : [p1, p2]), { harusOk: true });
    await banding("antrean ganda", "tablet", ...tk(sesi, "rahasia-uji", 1, [p1, p1]));
    await banding("aktual negatif", "tablet", ...tk(sesi, "rahasia-uji", -1, null));
    await banding("sudah ditutup", "tablet", ...tk(tutup, "rahasia-uji", 1, null), { harusOk: true });
    await banding("perangkat salah", "tablet", ...tk(sesi, "salah", 1, null));
    await banding("shift berjalan", "tablet", ...tk(sesi, "rahasia-uji", 1, null), siap([`insert into pos_kas_internal.shift_baru(sesi_id, pic_id, nama, label, awal, request_id) values ('${sesi}', '${u.id.kasir1}', 'K', 'P', 0, '0d000000-0000-4000-8000-0000000000b3')`,
      `INSERT INTO pos_kas_internal__shift_baru (id, sesi_id, pic_id, nama, label, awal, request_id) VALUES (UUID(), '${sesi}', '${u.id.kasir1}', 'K', 'P', 0, '0d000000-0000-4000-8000-0000000000b3')`]));
  });
});
