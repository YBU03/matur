// Uji pembanding M2 batch D: tutup kas tertinggal, hitung kas otomatis, ringkasan kasbon, ringkasan tim karyawan.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 120000;
/** Siapkan: daftar [SQL PG, SQL MySQL] dijalankan berurutan di masing-masing sisi. */
const siap = (...x: [string, string][]) => ({ pg: x.map((s) => s[0]).join(";\n"), my: async (c: PoolConnection) => { for (const [, m] of x) await c.query(m); } });

d("M2 batch D: kas tertinggal, kasbon, tim (PG vs MySQL)", async () => {
  const K = await import("../rpc/kas");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];

  it("tutup_kas_tertinggal", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const s = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0].id as string;
    const shift = (await baris("SELECT id FROM shift_outlet LIMIT 1"))[0].id as string;
    const lewat: [string, string] = [`update sesi_kas set batas_at = '2026-12-01 05:00:00+00' where id = '${s}'`, `UPDATE sesi_kas SET batas_at = '2026-12-01 05:00:00' WHERE id = '${s}'`];
    const serah: [string, string] = [`insert into pos_serah_terima(id, sesi_id, pic_id, shift_id, tanggal, mulai_at) values ('0d000000-0000-4000-8000-0000000000c1', '${s}', '${id.kasir1}', '${shift}', '2026-12-01', '2026-12-01 01:00:00+00')`,
      `INSERT INTO pos_serah_terima (id, sesi_id, pic_id, shift_id, tanggal, mulai_at) VALUES ('0d000000-0000-4000-8000-0000000000c1', '${s}', '${id.kasir1}', '${shift}', '2026-12-01', '2026-12-01 01:00:00')`];
    const tk = (aktual: number | null, alasan: string | null, sesi = s) => [`select tutup_kas_tertinggal('${sesi}', ${aktual ?? "null"}, ${alasan == null ? "null" : `'${alasan}'`})`,
      (k: Konteks) => K.tutupKasTertinggal(k, { p_sesi: sesi, p_aktual: aktual, p_alasan: alasan })] as const;
    await banding("tutup owner (lewat batas + serah terima)", "owner", ...tk(150000, "  tablet mati  "), { ...siap(lewat, serah), harusOk: true });
    await banding("tutup spv", "spv", ...tk(0, "uang hilang"), { ...siap(lewat), harusOk: true });
    await banding("tutup gudang (admin pos?)", "gudang", ...tk(5000, "tablet rusak"), siap(lewat));
    await banding("tutup kasir ditolak", "kasir1", ...tk(5000, "tablet rusak"), siap(lewat));
    await banding("kas masih aktif", "owner", ...tk(5000, "tablet rusak"));
    await banding("aktual negatif", "owner", ...tk(-1, "tablet rusak"), siap(lewat));
    await banding("alasan pendek", "owner", ...tk(1, "abcd "), siap(lewat));
    const tutup = (await baris("SELECT id FROM sesi_kas WHERE ditutup_at IS NOT NULL LIMIT 1"))[0].id as string;
    await banding("sudah ditutup", "owner", ...tk(1, "tablet rusak", tutup));
  });

  it("hitung_kas_otomatis", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const s = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NOT NULL ORDER BY dibuka_at DESC LIMIT 1", [o1]))[0].id as string;
    const oto = (catatan: string | null): [string, string] => [`update sesi_kas set tutup_otomatis = true, dihitung_at = null, kas_seharusnya = 250000, modal_laci = 100000, catatan_tutup = ${catatan == null ? "null" : `'${catatan}'`} where id = '${s}'`,
      `UPDATE sesi_kas SET tutup_otomatis = TRUE, dihitung_at = NULL, kas_seharusnya = 250000, modal_laci = 100000, catatan_tutup = ${catatan == null ? "NULL" : `'${catatan}'`} WHERE id = '${s}'`];
    const hk = (aktual: number | null, cat: string | null) => [`select hitung_kas_otomatis('${s}', ${aktual ?? "null"}, ${cat == null ? "null" : `'${cat}'`})`,
      (k: Konteks) => K.hitungKasOtomatis(k, { p_sesi: s, p_aktual: aktual, p_catatan: cat })] as const;
    await banding("sesuai", "owner", ...hk(250000, null), { ...siap(oto("Tutup otomatis.")), harusOk: true });
    await banding("selisih dengan catatan", "spv", ...hk(240000, " kurang 10rb "), { ...siap(oto("Tutup otomatis.")), harusOk: true });
    await banding("catatan_tutup null", "owner", ...hk(250000, ""), { ...siap(oto(null)), harusOk: true });
    await banding("selisih tanpa catatan", "owner", ...hk(1, "ab"), siap(oto("x")));
    await banding("negatif", "owner", ...hk(-5, "ab"), siap(oto("x")));
    await banding("kasir ditolak", "kasir1", ...hk(250000, null), siap(oto("x")));
    await banding("bukan otomatis", "owner", ...hk(250000, null));
    await banding("sudah dihitung", "owner", ...hk(250000, null), siap(oto("x"), [`update sesi_kas set dihitung_at = now() where id = '${s}'`, `UPDATE sesi_kas SET dihitung_at = UTC_TIMESTAMP(6) WHERE id = '${s}'`]));
  });

  it("ringkasan_kasbon", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const kb = (await baris("SELECT id, outlet_id FROM kasbon_staf WHERE outlet_id = ? LIMIT 1", [o1]))[0].id as string;
    const sl = await baris("SELECT s.id, g.status FROM slip_gaji s JOIN penggajian g ON g.id = s.penggajian_id");
    const fin = sl.find((x) => x.status === "final")!.id, dr = sl.filter((x) => x.status === "draft").map((x) => x.id);
    const pot = siap([`insert into kasbon_potongan(kasbon_id, slip_id, jumlah) values ('${kb}', '${fin}', 50000), ('${kb}', '${dr[0]}', 25000), ('${kb}', '${dr[1]}', 5000)`,
      `INSERT INTO kasbon_potongan (kasbon_id, slip_id, jumlah) VALUES ('${kb}', '${fin}', 50000), ('${kb}', '${dr[0]}', 25000), ('${kb}', '${dr[1]}', 5000)`]);
    const rk = (o: string) => [`select ringkasan_kasbon('${o}')`, (k: Konteks) => K.ringkasanKasbon(k, { p_outlet: o })] as const;
    for (const s of ["owner", "hrd", "finance"]) await banding(`kasbon o1 ${s}`, s, ...rk(o1), { ...pot, harusOk: true });
    await banding("kasbon o2", "hrd", ...rk(o2), { harusOk: true });
    await banding("kasbon spv ditolak", "spv", ...rk(o1));
    await banding("kasbon outlet tak ada", "owner", ...rk("0d000000-0000-4000-8000-000000000009"));
  });

  it("ringkasan_tim_karyawan", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const shift = (await baris("SELECT id FROM shift_outlet LIMIT 1"))[0].id as string;
    const hari = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    const J = ["0d000000-0000-4000-8000-0000000000d1", "0d000000-0000-4000-8000-0000000000d2", "0d000000-0000-4000-8000-0000000000d3"];
    const A = ["0d000000-0000-4000-8000-0000000000e1", "0d000000-0000-4000-8000-0000000000e2", "0d000000-0000-4000-8000-0000000000e3"];
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0].id as string;
    const isi = siap(
      [`insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status) values ('${J[0]}', '${o1}', '${shift}', '${id.kasir1}', '${hari}', 'terbit'), ('${J[1]}', '${o1}', '${shift}', '${id.barista1}', '${hari}', 'terbit'), ('${J[2]}', '${o1}', '${shift}', '${id.spv}', '2026-11-01', 'terbit')`,
        `INSERT INTO jadwal_shift (id, outlet_id, shift_id, pengguna_id, tanggal, status) VALUES ('${J[0]}', '${o1}', '${shift}', '${id.kasir1}', '${hari}', 'terbit'), ('${J[1]}', '${o1}', '${shift}', '${id.barista1}', '${hari}', 'terbit'), ('${J[2]}', '${o1}', '${shift}', '${id.spv}', '2026-11-01', 'terbit')`],
      [`insert into absensi(id, outlet_id, pengguna_id, jadwal_id, tanggal, status, masuk_at, pulang_at) values ('${A[0]}', '${o1}', '${id.kasir1}', '${J[0]}', '${hari}', 'tepat', now() - interval '1 hour', null), ('${A[1]}', '${o1}', '${id.spv}', '${J[2]}', '2026-11-01', 'telat', now() - interval '2 hour', null), ('${A[2]}', '${o1}', '${id.barista1}', '${J[1]}', '${hari}', 'tepat', now() - interval '3 hour', now() - interval '1 hour')`,
        `INSERT INTO absensi (id, outlet_id, pengguna_id, jadwal_id, tanggal, status, masuk_at, pulang_at) VALUES ('${A[0]}', '${o1}', '${id.kasir1}', '${J[0]}', '${hari}', 'tepat', UTC_TIMESTAMP(6) - INTERVAL 1 HOUR, NULL), ('${A[1]}', '${o1}', '${id.spv}', '${J[2]}', '2026-11-01', 'telat', UTC_TIMESTAMP(6) - INTERVAL 2 HOUR, NULL), ('${A[2]}', '${o1}', '${id.barista1}', '${J[1]}', '${hari}', 'tepat', UTC_TIMESTAMP(6) - INTERVAL 3 HOUR, UTC_TIMESTAMP(6) - INTERVAL 1 HOUR)`],
      [`insert into pos_tim_anggota(sesi_id, pengguna_id, absensi_id, nama) values ('${sesi}', '${id.barista1}', '${A[2]}', 'Barista')`, `INSERT INTO pos_tim_anggota (sesi_id, pengguna_id, absensi_id, nama) VALUES ('${sesi}', '${id.barista1}', '${A[2]}', 'Barista')`]);
    const rt = (o: string) => [`select ringkasan_tim_karyawan('${o}')`, (k: Konteks) => K.ringkasanTimKaryawan(k, { p_outlet: o })] as const;
    await banding("tim o1 kasir", "kasir1", ...rt(o1), { ...isi, harusOk: true });
    await banding("tim o1 spv", "spv", ...rt(o1), { ...isi, harusOk: true });
    await banding("tim o2 spv (tanpa sesi?)", "spv", ...rt(o2), { harusOk: true });
    await banding("tim owner ditolak", "owner", ...rt(o1));
    await banding("tim kasir outlet lain", "kasir2", ...rt(o1));
  });
});
