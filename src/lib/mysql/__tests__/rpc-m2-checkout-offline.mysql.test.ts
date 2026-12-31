// Uji pembanding: buat_transaksi offline yang tersinkron sesudah kas ditutup
// (sebelum tutup → kas lama & antrean berkurang; sesudah tutup → kas harian baru + log sinkron_pos_ke_kas_baru).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const SESI = "39d37d34-9eb6-450b-8a07-929a3886c6ee", IZ = "64abaa5f-6294-407d-8814-53795f1ef685";
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec";
const C1 = "0d000000-0000-4000-8000-0000000005a1", C2 = "0d000000-0000-4000-8000-0000000005a2";
type Json = Record<string, unknown>;

d("M2: checkout offline ke kas tertutup (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  const C = await import("../rpc/pos-checkout");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("offline ke kas tertutup", { timeout: 300000 }, async () => {
    const { banding, o1 } = u;
    const tutup = new Date(Date.now() - 120000), iso = (x: Date) => x.toISOString();
    const my = (x: Date) => x.toISOString().replace("T", " ").replace("Z", "");
    const fixture = (pending: string[]) => ({
      pg: `set session_replication_role = replica; update sesi_kas set ditutup_at = '${iso(tutup)}', rekap_status = 'sementara', fisik_akhir = 250000, pending_offline = ${pending.length} where id = '${SESI}';
        ${pending.map((c) => `insert into matur_internal.pos_pending(client_id, sesi_id) values ('${c}', '${SESI}')`).join(";")}${pending.length ? ";" : ""} update pos_perangkat set antrean_jumlah = 0 where outlet_id = '${o1}'; set session_replication_role = origin`,
      my: async (c: PoolConnection) => {
        await c.query("UPDATE sesi_kas SET ditutup_at = ?, rekap_status = 'sementara', fisik_akhir = 250000, pending_offline = ? WHERE id = ?", [my(tutup), pending.length, SESI]);
        for (const x of pending) await c.query("INSERT INTO matur_internal__pos_pending (client_id, sesi_id) VALUES (?, ?)", [x, SESI]);
        await c.query("UPDATE pos_perangkat SET antrean_jumlah = 0 WHERE outlet_id = ?", [o1]);
        // resep_hash katalog dihitung ulang di MySQL (caveat cutover): samakan izin dengan katalog sisi MySQL
        const kat = (await C.katalogPos({ c, uid: u.id.tablet }, o1)) as { resep_hash: string } | null;
        await c.query("UPDATE matur_internal__pos_izin SET katalog = JSON_SET(katalog, '$.resep_hash', ?) WHERE id = ?", [kat!.resep_hash, IZ]);
      },
      hasil: samarId,
      abaikan: ["matur_internal__pos_izin.katalog.resep_hash"],
    });
    const p = (client: string, w: Date): Json => ({ outlet_id: o1, sesi_id: SESI, izin_id: IZ, device_token: "rahasia-uji", pos_token: "token-uji", kanal: "langsung", tipe: "dine_in",
      client_id: client, sinkron_offline: true, waktu_asli: iso(w), metode: "tunai", items: [{ menu_id: M1, qty: 1 }] });
    const bt = (x: Json) => [`select buat_transaksi(${lit(x)})`, (k: Konteks) => R.panggilRpc(k, "buat_transaksi", { p: x })] as const;
    await banding("offline sebelum tutup", "tablet", ...bt(p(C1, new Date(tutup.getTime() - 30000))), { ...fixture([C1, C2]), harusOk: true });
    await banding("offline sebelum tutup terakhir", "tablet", ...bt(p(C1, new Date(tutup.getTime() - 30000))), { ...fixture([C1]), harusOk: true });
    await banding("offline sesudah tutup", "tablet", ...bt(p(C2, new Date(Date.now() - 10000))), { ...fixture([C1]), harusOk: true });
    await banding("online ke kas tertutup", "tablet", ...bt({ ...p(C2, new Date()), sinkron_offline: false }), fixture([]));
  });
});
