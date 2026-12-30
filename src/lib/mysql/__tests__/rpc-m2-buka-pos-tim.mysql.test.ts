// Uji pembanding M2 batch L: buka_pos_tim (skema PIN tim lama; outlet ber-akun POS ditolak di awal).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 240000;
const PIN_HASH = "$2a$06$Uy5iTlOoP.wvZ.r9sFIsceMVNts7ZEPClG6NkoeCUh2twCIgl0vLa"; // PIN uji 246810
type Siap = [string, string];
const siap = (...x: Siap[]) => ({ pg: x.map((s) => s[0]).join(";\n"), my: async (c: PoolConnection) => { for (const [, m] of x) await c.query(m); } });
const TOKEN = "t".repeat(48);

d("M2 batch L: buka POS tim (PG vs MySQL)", async () => {
  const PT = await import("../rpc/pos-tim");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];

  it("buka_pos_tim", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0].id as string;
    const hari = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    const SX = "0d000000-0000-4000-8000-0000000001a1", J1 = "0d000000-0000-4000-8000-0000000001a2", J2 = "0d000000-0000-4000-8000-0000000001a3", A1 = "0d000000-0000-4000-8000-0000000001a4", A2 = "0d000000-0000-4000-8000-0000000001a5";
    const tanpaAkses: Siap = [`delete from matur_internal.pos_outlet_akses where outlet_id = '${o1}'`, `DELETE FROM matur_internal__pos_outlet_akses WHERE outlet_id = '${o1}'`];
    const tutupHarian: Siap = [`update sesi_kas set ditutup_at = '2026-12-30 00:00:00+00' where id = '${sesi}'`, `UPDATE sesi_kas SET ditutup_at = '2026-12-30 00:00:00' WHERE id = '${sesi}'`];
    const bukanHarian: Siap = [`update sesi_kas set kas_harian = false where id = '${sesi}'`, `UPDATE sesi_kas SET kas_harian = FALSE WHERE id = '${sesi}'`];
    const jadwal: Siap[] = [
      [`insert into shift_outlet(id, outlet_id, nama, jam_mulai, jam_selesai) values ('${SX}', '${o1}', 'Uji Sehari', '00:00', '23:59')`, `INSERT INTO shift_outlet (id, outlet_id, nama, jam_mulai, jam_selesai) VALUES ('${SX}', '${o1}', 'Uji Sehari', '00:00', '23:59')`],
      [`insert into jadwal_shift(id, outlet_id, shift_id, pengguna_id, tanggal, status) values ('${J1}', '${o1}', '${SX}', '${id.kasir1}', '${hari}', 'terbit'), ('${J2}', '${o1}', '${SX}', '${id.spv}', '${hari}', 'terbit')`,
        `INSERT INTO jadwal_shift (id, outlet_id, shift_id, pengguna_id, tanggal, status) VALUES ('${J1}', '${o1}', '${SX}', '${id.kasir1}', '${hari}', 'terbit'), ('${J2}', '${o1}', '${SX}', '${id.spv}', '${hari}', 'terbit')`],
      [`insert into absensi(id, outlet_id, pengguna_id, jadwal_id, tanggal, status, masuk_at) values ('${A1}', '${o1}', '${id.kasir1}', '${J1}', '${hari}', 'tepat', now() - interval '2 minutes'), ('${A2}', '${o1}', '${id.spv}', '${J2}', '${hari}', 'tepat', now() - interval '2 minutes')`,
        `INSERT INTO absensi (id, outlet_id, pengguna_id, jadwal_id, tanggal, status, masuk_at) VALUES ('${A1}', '${o1}', '${id.kasir1}', '${J1}', '${hari}', 'tepat', UTC_TIMESTAMP(6) - INTERVAL 2 MINUTE), ('${A2}', '${o1}', '${id.spv}', '${J2}', '${hari}', 'tepat', UTC_TIMESTAMP(6) - INTERVAL 2 MINUTE)`],
      [`update matur_internal.pos_pin set pin_hash = '${PIN_HASH}' where pengguna_id = '${id.kasir1}'`, `UPDATE matur_internal__pos_pin SET pin_hash = '${PIN_HASH}' WHERE pengguna_id = '${id.kasir1}'`],
    ];
    const bp = (kode: string | null, pin: string | null, modal: number | null, anggota: string[] | null, token = TOKEN) => [
      `select buka_pos_tim('${o1}', 'rahasia-uji', ${lit(kode)}, ${lit(pin)}, ${modal ?? "null"}, ${anggota ? `array[${anggota.map((x) => `'${x}'`).join(", ")}]::uuid[]` : "null"}, ${lit(token)})`,
      (k: Konteks) => PT.bukaPosTim(k, { p_outlet: o1, p_device: "rahasia-uji", p_kode: kode, p_pin: pin, p_modal: modal, p_anggota: anggota, p_token: token })] as const;
    const o = { abaikan: ["matur_internal__pos_izin.katalog"], hasil: samarId };
    const kode = " Uji Kode 3 ";
    await banding("outlet ber-akun POS", "tablet", ...bp(kode, "246810", 100000, [id.kasir1]), o);
    await banding("kas harian terbuka", "tablet", ...bp(kode, "246810", 100000, [id.kasir1]), { ...o, ...siap(tanpaAkses) });
    await banding("buka tim", "tablet", ...bp(kode, "246810", 100000, [id.kasir1, id.spv]), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal), harusOk: true });
    await banding("PIN salah", "tablet", ...bp(kode, "111111", 100000, [id.kasir1]), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal) });
    await banding("token pendek", "tablet", ...bp(kode, "246810", 100000, [id.kasir1], "pendek"), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal) });
    await banding("pembuka bukan anggota", "tablet", ...bp(kode, "246810", 100000, [id.spv]), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal) });
    await banding("anggota berulang", "tablet", ...bp(kode, "246810", 100000, [id.kasir1, id.kasir1]), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal) });
    await banding("anggota belum absen", "tablet", ...bp(kode, "246810", 100000, [id.kasir1, id.barista1]), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal) });
    await banding("tanpa jadwal", "tablet", ...bp(kode, "246810", 100000, [id.kasir1]), { ...o, ...siap(tanpaAkses, tutupHarian, jadwal[3]) });
    await banding("sesi lain terbuka", "tablet", ...bp(kode, "246810", 100000, [id.kasir1]), { ...o, ...siap(tanpaAkses, bukanHarian, ...jadwal) });
    await banding("perangkat salah", "kasir1", ...bp(kode, "246810", 100000, [id.kasir1]), { ...o, ...siap(tanpaAkses, tutupHarian, ...jadwal) });
  });
});
