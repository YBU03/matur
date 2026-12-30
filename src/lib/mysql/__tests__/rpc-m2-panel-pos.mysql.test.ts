// Uji pembanding M2 batch L: panel_pos_admin per peran (filter outlet HRD/Gudang, uang hanya untuk peran berhak).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 240000;
// urutan elemen jsonb_agg tanpa ORDER BY tidak dijamin PostgreSQL: bandingkan sebagai himpunan
const urutDalam = (h: unknown): unknown => {
  if (Array.isArray(h)) return h.map(urutDalam);
  if (h && typeof h === "object") return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, (k === "tugas" || k === "anggota") && Array.isArray(v) ? v.map((x) => JSON.stringify(x)).sort() : urutDalam(v)]));
  return h;
};

d("M2 batch L: panel POS admin (PG vs MySQL)", async () => {
  const PP = await import("../rpc/pos-panel");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  it("panel_pos_admin", { timeout: T }, async () => {
    const { banding, id, o1 } = u;
    const [sesi] = (await u.p.query("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL", [o1]))[0] as { id: string }[];
    const [shift] = (await u.p.query("SELECT id FROM shift_outlet WHERE outlet_id = ? LIMIT 1", [o1]))[0] as { id: string }[];
    const jam = new Date(Date.now() - 36e5).toISOString().replace("T", " ").slice(0, 19);
    const A = "c718f287-a2d4-497d-92b5-2d48a61c7224", B = "3bf31db7-90d7-4280-b6ca-b4b9447c6b4b";
    const isi = {
      pg: `insert into matur_internal.pos_pindah(id, sesi_id, asal_id, tujuan_id, admin_id, alasan, diminta_at, aman_at, selesai_at) values ('0d000000-0000-4000-8000-0000000001b1', '${sesi.id}', '${A}', '${B}', '${id.owner}', 'tablet rusak', '2026-12-30 05:00:00+00', '2026-12-30 05:01:00+00', '2026-12-30 05:02:00+00');
        insert into pos_serah_terima(id, sesi_id, pic_id, shift_id, tanggal, mulai_at, pic_sebelum_id, fisik, seharusnya, catatan) values ('0d000000-0000-4000-8000-0000000001b2', '${sesi.id}', '${id.kasir1}', '${shift.id}', '2026-12-30', '${jam}+00', '${id.spv}', 150000, 150000, 'aman')`,
      my: async (c: PoolConnection) => {
        await c.query(`INSERT INTO matur_internal__pos_pindah (id, sesi_id, asal_id, tujuan_id, admin_id, alasan, diminta_at, aman_at, selesai_at) VALUES ('0d000000-0000-4000-8000-0000000001b1', ?, ?, ?, ?, 'tablet rusak', '2026-12-30 05:00:00', '2026-12-30 05:01:00', '2026-12-30 05:02:00')`, [sesi.id, A, B, id.owner]);
        await c.query(`INSERT INTO pos_serah_terima (id, sesi_id, pic_id, shift_id, tanggal, mulai_at, pic_sebelum_id, fisik, seharusnya, catatan) VALUES ('0d000000-0000-4000-8000-0000000001b2', ?, ?, ?, '2026-12-30', ?, ?, 150000, 150000, 'aman')`, [sesi.id, id.kasir1, shift.id, jam, id.spv]);
      },
    };
    const panggil = ["select panel_pos_admin()", (k: Konteks) => PP.panelPosAdmin(k)] as const;
    for (const siapa of ["owner", "adminpusat", "hrd", "gudang", "finance", "spv"]) await banding(`panel ${siapa}`, siapa, ...panggil, { ...isi, harusOk: true, hasil: urutDalam });
    for (const siapa of ["kasir1", "pemantau", "mitra"]) await banding(`panel ${siapa} ditolak`, siapa, ...panggil);
  });
});
