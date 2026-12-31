// Uji pembanding M5a-3: buka/finalkan penggajian, ubah slip manual, rekening sendiri.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000007${String(n).padStart(2, "0")}`;
const KAT = "d9d33f1a-abb3-4cc6-a7e5-d2ee5da17a2c";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0")); },
  };
}

d("M5a-3: penggajian (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("penggajian", { timeout: T }, async () => {
    const { banding, id, o1, o2 } = u;
    const HJ = `'{"belum_lengkap":0,"menit_lembur":30,"aturan":{}}'`;
    const fx = fixture([
      `insert into biaya_outlet(id, mode, outlet_id, tanggal, kategori_id, jumlah, keterangan, sumber) values ('${ID(1)}', 'asli', '${o2}', '2026-10-31', '${KAT}', 90000, 'Gaji lama', 'pusat')`,
      `insert into penggajian(id, mode, outlet_id, periode, status) values ('${ID(10)}', 'asli', '${o1}', '2026-11-01', 'draft'), ('${ID(11)}', 'asli', '${o2}', '2026-10-01', 'final'), ('${ID(12)}', 'asli', '${o1}', '2026-09-01', 'draft')`,
      `update penggajian set biaya_id = '${ID(1)}', final_at = '2026-11-01 01:00:00' where id = '${ID(11)}'`,
      `insert into slip_gaji(id, penggajian_id, pengguna_id, nama, total, pendapatan, potongan, hitungan_jam, jam_disetujui) values
        ('${ID(20)}', '${ID(10)}', '${id.kasir1}', 'Kasir Satu', 150000, '[{"nama":"Gaji pokok","jumlah":150000},{"nama":"Bonus","jumlah":5000,"manual":true}]', '[{"nama":"Kasbon","jumlah":2000,"kasbon":true},{"nama":"Telat","jumlah":1000}]', ${HJ}, true),
        ('${ID(21)}', '${ID(10)}', '${id.barista1}', 'Barista Satu', 80000, '[{"nama":"Gaji pokok","jumlah":80000}]', '[]', '{"belum_lengkap":0}', false),
        ('${ID(22)}', '${ID(11)}', '${id.kasir2}', 'Kasir Dua', 90000, '[]', '[]', '{"belum_lengkap":0}', false),
        ('${ID(23)}', '${ID(12)}', '${id.kasir1}', 'Kasir Satu', 70000, '[]', '[]', '{}', false)`,
    ]);
    const ok = { ...fx, harusOk: true };
    const fin = (p: string) => rpc("finalkan_penggajian", { p_id: p }, { p_id: "uuid" });
    await banding("finalkan", "hrd", ...fin(ID(10)), ok);
    await banding("finalkan sudah final", "owner", ...fin(ID(11)), ok);
    await banding("finalkan perlu hitung ulang", "hrd", ...fin(ID(12)), fx);
    await banding("finalkan lembur belum disetujui", "hrd", ...fin(ID(10)), { ...fx, pg: fx.pg + `;\nupdate slip_gaji set jam_disetujui = false where id = '${ID(20)}'`,
      my: async (c) => { await fx.my(c); await c.query(`update slip_gaji set jam_disetujui = 0 where id = '${ID(20)}'`); } });
    await banding("finalkan kosong", "hrd", ...fin(ID(10)), { ...fx, pg: fx.pg + `;\nupdate slip_gaji set total = 0 where penggajian_id = '${ID(10)}'`,
      my: async (c) => { await fx.my(c); await c.query(`update slip_gaji set total = 0 where penggajian_id = '${ID(10)}'`); } });
    await banding("finalkan finance", "finance", ...fin(ID(10)), fx);
    await banding("finalkan tidak ada", "hrd", ...fin(ID(99)), fx);
    const bk = (p: string) => rpc("buka_penggajian", { p_id: p }, { p_id: "uuid" });
    await banding("buka", "hrd", ...bk(ID(11)), ok);
    await banding("buka draft", "owner", ...bk(ID(10)), ok);
    await banding("buka kasir", "kasir1", ...bk(ID(11)), fx);
    const um = (s: string, pp: unknown, pq: unknown) => rpc("ubah_manual_slip", { p_slip: s, p_pendapatan: pp, p_potongan: pq }, { p_slip: "uuid" });
    await banding("ubah manual", "hrd", ...um(ID(20), [{ nama: "  Insentif  ", jumlah: 7000 }, { nama: "", jumlah: 5 }, { nama: "Nol", jumlah: 0 }], [{ nama: "Denda", jumlah: "3000" }]), ok);
    await banding("ubah manual kosong", "owner", ...um(ID(21), [], []), ok);
    await banding("ubah manual final", "hrd", ...um(ID(22), [], []), fx);
    await banding("ubah manual bukan daftar", "hrd", ...um(ID(20), { a: 1 }, []), fx);
    await banding("ubah manual jumlah salah", "hrd", ...um(ID(20), [{ nama: "X", jumlah: "abc" }], []), fx);
    await banding("ubah manual kasir", "kasir1", ...um(ID(20), [], []), fx);
  });

  it("rekening sendiri", { timeout: T }, async () => {
    const { banding } = u;
    const rk = (b: unknown, n: unknown, nm: unknown) => rpc("simpan_rekening_sendiri", { p_bank: b, p_nomor: n, p_nama: nm });
    await banding("rekening ubah", "kasir2", ...rk(" BRI ", "1234 5678 90", " Kasir Satu "), { harusOk: true });
    await banding("rekening baru", "kasir1", ...rk("BNI", "0987654321", "Kasir Satu"), { harusOk: true, pg: `delete from gaji_staf where pengguna_id in (select id from pengguna where email like 'kasir1@%')`,
      my: async (c) => { await c.query("delete from gaji_staf where pengguna_id in (select id from pengguna where email like 'kasir1@%')"); } });
    await banding("rekening salah", "kasir1", ...rk("B", "12", "K"), {});
    await banding("rekening hrd", "hrd", ...rk("BRI", "1234567", "HRD"), {});
    await banding("rekening tablet", "tablet", ...rk("BRI", "1234567", "Tab"), {});
  });
});
