// Uji pembanding M4b: rekap_harian, rincian_harian, sesi_catatan_harian, riwayat_perbaikan_harian, koreksi_biaya_final.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const SESI = "d64a6db1-7bbc-4638-be4d-1eea341198f6";
const BY = "85e2b3ff-3663-4bfb-a4d0-abe5dd49078a", BY_O2 = "df365672-a238-48d8-8e68-8daf7d1b4161", BY_BELANJA = "0067c2de-f213-40bd-a1f5-e34aa74129a3";
const KAT = "92c16abe-4946-4598-a70e-df1bf80bf683";
const TRX = "2bd7ca6d-5b9f-4954-a927-84b168b690bf";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0")); },
  };
}

d("M4b: Catatan Harian (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const fxDasar = () => fixture([
    `update sesi_kas set setoran = 500000, seharusnya = 480000, selisih = 20000, kas_seharusnya = 600000 where id = '${SESI}'`,
    `update biaya_outlet set sesi_kas_id = '${SESI}' where id = '${BY}'`,
  ]);

  it("rekap, rincian, sesi", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fxDasar();
    const rk = (o: unknown, p: unknown) => [`select rekap_harian(${lit(o)}::uuid, ${lit(p)}::date)`, (k: Konteks) => R.panggilRpc(k, "rekap_harian", { p_outlet: o, p_periode: p })] as const;
    await banding("rekap des o1", "finance", ...rk(o1, "2026-12-15"), { ...fx, harusOk: true });
    await banding("rekap nov o2", "spv", ...rk(o2, "2026-11-01"), { ...fx });
    await banding("rekap nov o1 kasir", "kasir1", ...rk(o1, "2026-11-01"), { ...fx, harusOk: true });
    await banding("rekap jan o1", "owner", ...rk(o1, "2027-01-01"), { ...fx, harusOk: true });
    await banding("rekap mitra lain", "mitra", ...rk(o2, "2026-12-01"), fx);
    const ri = (o: unknown, t: unknown) => [`select rincian_harian(${lit(o)}::uuid, ${lit(t)}::date)`, (k: Konteks) => R.panggilRpc(k, "rincian_harian", { p_outlet: o, p_tanggal: t })] as const;
    const urutItems = (h: unknown) => (Array.isArray(h) ? h.map((x) => ({ ...x, items: typeof x.items === "string" ? x.items.split(", ").sort().join(", ") : x.items, bayar: [...(x.bayar ?? [])].sort((p: { metode: string }, r: { metode: string }) => (p.metode < r.metode ? -1 : 1)) })) : h);
    await banding("rincian 30 des", "finance", ...ri(o1, "2026-12-30"), { ...fx, harusOk: true, hasil: urutItems });
    await banding("rincian 15 nov o2", "owner", ...ri(o2, "2026-11-15"), { ...fx, harusOk: true, hasil: urutItems });
    await banding("rincian ditolak", "kasir1", ...ri(o2, "2026-12-30"), fx);
    const ss = (o: unknown, a: unknown, b: unknown) => [`select sesi_catatan_harian(${lit(o)}::uuid, ${lit(a)}::date, ${lit(b)}::date)`, (k: Konteks) => R.panggilRpc(k, "sesi_catatan_harian", { o, d: a, a: b })] as const;
    await banding("sesi des o1", "finance", ...ss(o1, "2026-12-01", "2027-01-01"), { ...fx, harusOk: true });
    await banding("sesi spv", "spv", ...ss(o1, "2026-12-29", "2026-12-31"), { ...fx, harusOk: true });
    await banding("sesi periode salah", "owner", ...ss(o1, "2026-12-01", "2026-12-01"), fx);
    await banding("sesi kasir", "kasir1", ...ss(o1, "2026-12-01", "2026-12-31"), fx);
  });

  it("koreksi biaya final & riwayat", { timeout: T }, async () => {
    const { banding, o1, o2, id } = u;
    const fx = fixture([
      `update sesi_kas set setoran = 500000, seharusnya = 480000, selisih = 20000, kas_seharusnya = 600000 where id = '${SESI}'`,
      `update biaya_outlet set sesi_kas_id = '${SESI}' where id = '${BY}'`,
      `insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru, waktu) values ('${id.finance}', 'koreksi_transaksi', 'transaksi', '${TRX}', '{"total":1}', '{"total":2}', '2026-12-30 15:00:00')`,
      `insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru, waktu) values (null, 'update', 'biaya_outlet', '${BY}', '{"outlet_id":"${o1}","tanggal":"2026-12-29","keterangan":"lama"}', '{"outlet_id":"${o1}","tanggal":"2026-12-29","keterangan":null}', '2026-12-30 16:00:00')`,
      `insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru, waktu) values ('${id.owner}', 'koreksi_biaya_final', 'biaya_outlet', '${BY}', '{"outlet_id":"${o1}","tanggal":"2026-12-29"}', '{"outlet_id":"${o1}","tanggal":"2026-12-29","keterangan":"baru"}', '2026-12-30 16:00:00')`,
      `insert into log_aktivitas(pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru, waktu) values ('${id.owner}', 'update', 'biaya_outlet', '${BY_O2}', '{"outlet_id":"${o1}","tanggal":"2026-12-20","keterangan":"x"}', '{"outlet_id":"${o1}","tanggal":"2026-12-20"}', '2026-12-21 01:00:00')`,
    ]);
    const rw = (o: unknown, a: unknown, b: unknown) => [`select riwayat_perbaikan_harian(${lit(o)}::uuid, ${lit(a)}::date, ${lit(b)}::date)`, (k: Konteks) => R.panggilRpc(k, "riwayat_perbaikan_harian", { p_outlet: o, p_awal: a, p_akhir: b })] as const;
    // urutan PG hanya menurut waktu (desc); baris dengan waktu sama tidak berurutan pasti → urutkan tambahan di uji
    const urutW = (h: unknown) => (Array.isArray(h) ? [...h].sort((x, y) => (x.waktu < y.waktu ? 1 : x.waktu > y.waktu ? -1 : JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)) : h);
    await banding("riwayat o1", "finance", ...rw(o1, "2026-12-01", "2026-12-31"), { ...fx, harusOk: true, hasil: urutW });
    await banding("riwayat o2", "owner", ...rw(o2, "2026-11-01", "2026-12-31"), { ...fx, harusOk: true, hasil: urutW });
    await banding("riwayat ditolak", "kasir1", ...rw(o2, "2026-12-01", "2026-12-31"), fx);
    const kb = (id2: unknown, kat: unknown, ket: unknown, jml: unknown, sb: unknown, hps: unknown, als: unknown) =>
      [`select koreksi_biaya_final(${lit(id2)}::uuid, ${lit(kat)}::uuid, ${lit(ket)}, ${lit(jml)}::bigint, ${lit(sb)}, ${lit(hps)}::boolean, ${lit(als)})`,
        (k: Konteks) => R.panggilRpc(k, "koreksi_biaya_final", { p_id: id2, p_kategori: kat, p_keterangan: ket, p_jumlah: jml, p_sumber: sb, p_hapus: hps, p_alasan: als })] as const;
    const ok = { ...fx, harusOk: true };
    await banding("koreksi ringan spv", "spv", ...kb(BY, KAT, "  Galon isi ulang  ", null, null, null, null), ok);
    await banding("koreksi nominal finance", "finance", ...kb(BY, KAT, "galon", 1250000, "laci", false, "salah ketik"), ok);
    await banding("koreksi ke pusat", "owner", ...kb(BY, KAT, null, null, "pusat", false, "dibayar pusat"), ok);
    await banding("hapus final", "adminpusat", ...kb(BY, null, null, null, null, true, "dobel input"), ok);
    await banding("hapus tanpa sesi", "finance", ...kb(BY_O2, null, null, null, "", true, "dobel"), ok);
    await banding("nominal spv ditolak", "spv", ...kb(BY, KAT, null, 1, null, null, "ubah"), fx);
    await banding("tanpa alasan", "finance", ...kb(BY, KAT, null, 1, null, null, " a "), fx);
    await banding("tanpa kategori", "finance", ...kb(BY, null, null, null, null, null, null), fx);
    await banding("sumber salah", "finance", ...kb(BY, KAT, null, null, "bank", null, null), fx);
    await banding("nominal nol", "finance", ...kb(BY, KAT, null, 0, null, null, "x"), fx);
    await banding("belanja dilindungi", "owner", ...kb(BY_BELANJA, KAT, null, null, null, true, "hapus belanja"), fx);
    await banding("outlet lain", "kasir1", ...kb(BY_O2, KAT, null, null, null, null, null), fx);
    await banding("hilang", "owner", ...kb("0d000000-0000-4000-8000-000000000c01", KAT, null, null, null, null, null), fx);
  });
});
