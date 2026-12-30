// Uji pembanding M2 batch E: rekonsiliasi kas (periksa, koreksi pengeluaran, verifikasi), revisi aktual, rincian koreksi.
// Sidik md5 dibandingkan langsung (hasil pratinjau) dan dipakai silang: sidik hitungan MySQL harus diterima PostgreSQL.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 180000;
const siap = (...x: [string, string][]) => ({ pg: x.map((s) => s[0]).join(";\n"), my: async (c: PoolConnection) => { for (const [, m] of x) await c.query(m); } });

d("M2 batch E: rekonsiliasi & revisi (PG vs MySQL)", async () => {
  const RK = await import("../rpc/rekonsiliasi");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];
  /** Baca lewat port MySQL sebagai owner (tanpa menulis). */
  const baca = async <R>(fn: (k: Konteks) => Promise<R>) => { const c = await u.p.getConnection(); try { return await fn({ c, uid: u.id.owner }); } finally { c.release(); } };

  it("periksa_rekonsiliasi_kas", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE mode = 'asli' AND outlet_id IN (?, ?) ORDER BY dibuka_at DESC LIMIT 4", [o1, o2])).map((r) => r.id as string);
    const pk = (s: string) => [`select periksa_rekonsiliasi_kas('${s}')`, (k: Konteks) => RK.periksaRekonsiliasiKas(k, { p_sesi: s })] as const;
    for (const s of sesi) await banding(`periksa ${s.slice(0, 8)}`, "finance", ...pk(s), { harusOk: true });
    await banding("periksa kasir ditolak", "kasir1", ...pk(sesi[0]));
    await banding("periksa tidak ada", "owner", ...pk("0d000000-0000-4000-8000-000000000009"));
  });

  it("koreksi_rekonsiliasi_kas", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const tutup = (await baris("SELECT id FROM sesi_kas WHERE mode = 'asli' AND outlet_id = ? ORDER BY ditutup_at IS NULL, dibuka_at DESC LIMIT 2", [o1])).map((r) => r.id as string);
    const [S1, S2] = tutup;
    const T1 = (await baca((k) => RK.tanggalSesi(k, S1)))!, T2 = (await baca((k) => RK.tanggalSesi(k, S2)))!;
    const B = (await baris("SELECT id FROM biaya_outlet WHERE outlet_id = ? AND mode = 'asli' AND deleted_at IS NULL AND id NOT IN (SELECT biaya_id FROM belanja_bahan_outlet WHERE biaya_id IS NOT NULL) ORDER BY tanggal DESC LIMIT 1", [o1]))[0].id as string;
    const tempel = siap([`select set_config('matur.biaya_final', '1', true); update biaya_outlet set sesi_kas_id = '${S1}', tanggal = '${T1}', sumber = 'laci', jumlah = 20000 where id = '${B}'; select set_config('matur.biaya_final', '', true)`,
      `UPDATE biaya_outlet SET sesi_kas_id = '${S1}', tanggal = '${T1}', sumber = 'laci', jumlah = 20000 WHERE id = '${B}'`]);
    const sb = `(select md5(to_jsonb(b)::text) from biaya_outlet b where b.id = '${B}')`;
    const pg = (p: object, simpan: boolean) => simpan
      ? `select koreksi_rekonsiliasi_kas(x || jsonb_build_object('simpan', true, 'sidik', koreksi_rekonsiliasi_kas(x)->>'sidik')) from (select ${lit(p)} || jsonb_build_object('sidik_biaya', ${sb}) x) z`
      : `select koreksi_rekonsiliasi_kas(${lit(p)} || jsonb_build_object('sidik_biaya', ${sb}))`;
    const my = (p: object, simpan: boolean) => async (k: Konteks) => {
      const x = { ...p, sidik_biaya: await RK.sidikBiaya(k, B) };
      if (!simpan) return RK.koreksiRekonsiliasiKas(k, { p: x });
      const pr = await RK.koreksiRekonsiliasiKas(k, { p: x });
      return RK.koreksiRekonsiliasiKas(k, { p: { ...x, simpan: true, sidik: pr.sidik } });
    };
    const kr = (nama: string, siapa: string, p: object, simpan: boolean, harusOk = true) => banding(nama, siapa, pg(p, simpan), my(p, simpan), { ...tempel, harusOk });
    const alasan = "salah shift";
    await kr("pratinjau pindah shift", "finance", { id: B, sesi_id: S2, tanggal: T2, jumlah: 25000, sumber: "laci", alasan }, false);
    await kr("simpan pindah shift", "finance", { id: B, sesi_id: S2, tanggal: T2, jumlah: 25000, sumber: "laci", alasan }, true);
    await kr("simpan jadi pusat", "owner", { id: B, tanggal: T1, jumlah: 20000, sumber: "pusat", alasan }, true);
    await kr("simpan nominal saja", "adminpusat", { id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", alasan }, true);
    await kr("tanggal tidak cocok", "owner", { id: B, sesi_id: S2, tanggal: "2020-01-01", jumlah: 5000, sumber: "laci", alasan }, false, false);
    await kr("laci tanpa shift", "owner", { id: B, tanggal: T1, jumlah: 5000, sumber: "laci", alasan }, false, false);
    await kr("sumber salah", "owner", { id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "bank", alasan }, false, false);
    await kr("alasan pendek", "owner", { id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", alasan: " a " }, true, false);
    await kr("kasir ditolak", "kasir1", { id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", alasan }, false, false);
    await banding("sidik biaya basi", "owner", `select koreksi_rekonsiliasi_kas(${lit({ id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", sidik_biaya: "x" })})`,
      (k: Konteks) => RK.koreksiRekonsiliasiKas(k, { p: { id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", sidik_biaya: "x" } }), tempel);
    await banding("sidik pratinjau basi", "owner", `select koreksi_rekonsiliasi_kas(${lit({ id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", simpan: true, sidik: "x", alasan })} || jsonb_build_object('sidik_biaya', ${sb}))`,
      async (k: Konteks) => RK.koreksiRekonsiliasiKas(k, { p: { id: B, sesi_id: S1, tanggal: T1, jumlah: 5000, sumber: "laci", simpan: true, sidik: "x", alasan, sidik_biaya: await RK.sidikBiaya(k, B) } }), tempel);
  });

  it("verifikasi_transaksi_harian", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const ids = (await baris("SELECT id FROM transaksi WHERE status = 'lunas' AND mode = 'asli' AND outlet_id IN (?, ?) ORDER BY created_at DESC LIMIT 3", [o1, o2])).map((r) => r.id as string);
    const vf = (id: string, alasan: string, sidik?: string) => [
      `select verifikasi_transaksi_harian('${id}', ${sidik ? `'${sidik}'` : `rekonsiliasi_internal.sidik_transaksi('${id}')`}, '${alasan}')`,
      async (k: Konteks) => RK.verifikasiTransaksiHarian(k, { p_id: id, p_sidik: sidik ?? (await RK.sidikTransaksi(k, id)), p_alasan: alasan })] as const;
    // sidik dihitung MySQL lalu diserahkan ke PostgreSQL: harus diterima (md5 teks jsonb identik)
    for (const id of ids) {
      const s = (await baca((k) => RK.sidikTransaksi(k, id)))!;
      await banding(`verifikasi sidik silang ${id.slice(0, 8)}`, "finance", ...vf(id, " cocok ", s), { harusOk: true });
    }
    const s0 = (await baca((k) => RK.sidikTransaksi(k, ids[0])))!;
    await banding("verifikasi ulang (sudah)", "owner", ...vf(ids[0], "cek lagi"), { harusOk: true,
      ...siap([`insert into rekonsiliasi_internal.verifikasi_transaksi(id, transaksi_id, sidik, alasan, pengguna_id, nama, created_at) values ('0d000000-0000-4000-8000-0000000000f1', '${ids[0]}', '${s0}', 'cek awal', '${u.id.finance}', 'F', '2026-12-01 00:00:00+00')`,
        `INSERT INTO rekonsiliasi_internal__verifikasi_transaksi (id, transaksi_id, sidik, alasan, pengguna_id, nama, created_at) VALUES ('0d000000-0000-4000-8000-0000000000f1', '${ids[0]}', '${s0}', 'cek awal', '${u.id.finance}', 'F', '2026-12-01 00:00:00')`]) });
    await banding("sidik salah", "owner", ...vf(ids[0], "cek lagi", "abc"));
    await banding("alasan pendek", "owner", ...vf(ids[0], "ab"));
    await banding("kasir ditolak", "kasir1", ...vf(ids[0], "cek lagi"));
  });

  it("revisi_aktual_kas", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const s = (await baris("SELECT id, pos_tim, fisik_akhir, setoran FROM sesi_kas WHERE mode = 'asli' AND outlet_id = ? AND ditutup_at IS NOT NULL ORDER BY dibuka_at DESC LIMIT 1", [o1]))[0];
    const lama = Number(s.pos_tim) ? s.fisik_akhir : s.setoran;
    const rv = (p: object) => [`select revisi_aktual_kas(${lit(p)})`, (k: Konteks) => RK.revisiAktualKas(k, { p: p as never })] as const;
    await banding("revisi naik", "finance", ...rv({ sesi_id: s.id, aktual: Number(lama ?? 0) + 5000, sebelum: lama, alasan: " salah hitung " }), { harusOk: true });
    await banding("revisi sama (tanpa perubahan)", "owner", ...rv({ sesi_id: s.id, aktual: lama, sebelum: lama, alasan: "cek ulang" }));
    await banding("revisi pos_tim", "owner", ...rv({ sesi_id: s.id, aktual: 100, sebelum: 7000, alasan: "cek ulang" }), { harusOk: true,
      ...siap([`update sesi_kas set pos_tim = true, fisik_akhir = 7000, kas_seharusnya = 6000, modal_laci = 1000 where id = '${s.id}'`, `UPDATE sesi_kas SET pos_tim = TRUE, fisik_akhir = 7000, kas_seharusnya = 6000, modal_laci = 1000 WHERE id = '${s.id}'`]) });
    await banding("angka basi", "owner", ...rv({ sesi_id: s.id, aktual: 1, sebelum: -99, alasan: "cek ulang" }));
    await banding("pending offline", "owner", ...rv({ sesi_id: s.id, aktual: 1, sebelum: lama, alasan: "cek ulang" }),
      siap([`update sesi_kas set pending_offline = 2 where id = '${s.id}'`, `UPDATE sesi_kas SET pending_offline = 2 WHERE id = '${s.id}'`]));
    await banding("kas terbuka", "owner", ...rv({ sesi_id: (await baris("SELECT id FROM sesi_kas WHERE ditutup_at IS NULL LIMIT 1"))[0].id, aktual: 1, sebelum: null, alasan: "cek ulang" }));
    await banding("nominal tidak valid", "owner", ...rv({ sesi_id: s.id, aktual: "1.5", sebelum: lama, alasan: "cek ulang" }));
    await banding("kasir ditolak", "kasir1", ...rv({ sesi_id: s.id, aktual: 1, sebelum: lama, alasan: "cek ulang" }));
  });

  it("rincian_koreksi_penjualan", { timeout: T }, async () => {
    const { banding } = u;
    const ids = (await baris("SELECT t.id FROM transaksi t WHERE t.mode = 'asli' AND EXISTS (SELECT 1 FROM log_aktivitas l WHERE l.entitas = 'transaksi' AND l.entitas_id = t.id) LIMIT 2")).map((r) => r.id as string);
    const lain = (await baris("SELECT id FROM transaksi WHERE mode = 'asli' ORDER BY created_at DESC LIMIT 2")).map((r) => r.id as string);
    const rc = (tid: string) => [`select rincian_koreksi_penjualan('${tid}')`, (k: Konteks) => RK.rincianKoreksiPenjualan(k, { tid })] as const;
    for (const t of [...ids, ...lain]) await banding(`rincian ${t.slice(0, 8)}`, "finance", ...rc(t), { harusOk: true });
    await banding("rincian kasir (null)", "kasir1", ...rc(lain[0]));
  });
});
