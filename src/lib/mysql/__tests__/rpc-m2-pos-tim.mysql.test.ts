// Uji pembanding M2 batch I: void POS langsung (stok + notifikasi) dan draft POS tim.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 180000;
const siap = (...x: [string, string][]) => ({ pg: x.map((s) => s[0]).join(";\n"), my: async (c: PoolConnection) => { for (const [, m] of x) await c.query(m); } });
const ABAIKAN = ["matur_internal__pos_izin.katalog"];

d("M2 batch I: POS tim (PG vs MySQL)", async () => {
  const PT = await import("../rpc/pos-tim");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const baris = async (sql: string, p: unknown[] = []) => (await u.p.query<RowDataPacket[]>(sql, p))[0];

  it("void_pos_langsung", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const t = (await baris(`SELECT t.id, t.sesi_kas_id FROM transaksi t WHERE t.outlet_id = ? AND t.status = 'lunas' AND t.mode = 'asli' AND EXISTS (SELECT 1 FROM mutasi_stok m WHERE m.ref_id = t.id) ORDER BY t.created_at DESC LIMIT 1`, [o1]))[0];
    const buka = siap([`update sesi_kas set ditutup_at = null where id = '${t.sesi_kas_id}'`, `UPDATE sesi_kas SET ditutup_at = NULL WHERE id = '${t.sesi_kas_id}'`]);
    const vp = (dev: string | null, kat: string | null, cat: string | null, nm: string | null, tr = t.id as string) => [
      `select void_pos_langsung('${o1}', ${lit(dev)}, '${tr}', ${lit(kat)}, ${lit(cat)}, ${lit(nm)})`,
      (k: Konteks) => PT.voidPosLangsung(k, { p_outlet: o1, p_device: dev, p_transaksi: tr, p_kategori: kat, p_catatan: cat, p_nama: nm })] as const;
    await banding("void kasir", "kasir1", ...vp("rahasia-uji", " Salah input ", "pesanan dobel", " Rina "), { ...buka, harusOk: true });
    await banding("void spv", "spv", ...vp("rahasia-uji", "Komplain", "rasa tidak sesuai", "Budi"), { ...buka, harusOk: true });
    await banding("void sesi tutup", "kasir1", ...vp("rahasia-uji", "Komplain", "rasa beda", "Budi"));
    await banding("void wajib PIN", "kasir1", ...vp("rahasia-uji", "Komplain", "rasa beda", "Budi"),
      siap([`update outlet set void_wajib_pin = true where id = '${o1}'`, `UPDATE outlet SET void_wajib_pin = TRUE WHERE id = '${o1}'`]));
    await banding("void catatan pendek", "kasir1", ...vp("rahasia-uji", "Komplain", "ab", "Budi"), buka);
    await banding("void nama pendek", "kasir1", ...vp("rahasia-uji", "Komplain", "rasa beda", "B"), buka);
    await banding("void tanpa kategori", "kasir1", ...vp("rahasia-uji", "  ", "rasa beda", "Budi"), buka);
    await banding("void perangkat salah", "kasir1", ...vp("salah", "Komplain", "rasa beda", "Budi"), buka);
    await banding("void kasir outlet lain", "kasir2", ...vp("rahasia-uji", "Komplain", "rasa beda", "Budi"), buka);
    const v = (await baris("SELECT id FROM transaksi WHERE status = 'void' AND outlet_id = ? LIMIT 1", [o1]))[0]?.id as string | undefined;
    if (v) await banding("void sudah void", "kasir1", ...vp("rahasia-uji", "Komplain", "rasa beda", "Budi", v));
  });

  it("draft_pos_tim", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const sesi = (await baris("SELECT id FROM sesi_kas WHERE outlet_id = ? AND ditutup_at IS NULL AND pos_tim", [o1]))[0].id as string;
    const DR = "0d000000-0000-4000-8000-0000000000d9";
    const tarik: [string, string] = [`update matur_internal.pos_izin set ditarik_at = '2026-12-01 00:00:00+00' where ditarik_at is null`, "UPDATE matur_internal__pos_izin SET ditarik_at = '2026-12-01 00:00:00' WHERE ditarik_at IS NULL"];
    const draft: [string, string] = [`insert into pesanan_draft(id, outlet_id, label, items, total, sesi_kas_id, dibuat_oleh, created_at, updated_at) values ('${DR}', '${o1}', 'Meja 1', '[{"menu_id":"x","qty":1}]', 15000, '${sesi}', '${u.id.kasir1}', '2026-12-01 00:00:00+00', '2026-12-01 00:00:00+00')`,
      `INSERT INTO pesanan_draft (id, outlet_id, label, items, total, sesi_kas_id, dibuat_oleh, created_at, updated_at) VALUES ('${DR}', '${o1}', 'Meja 1', '[{"menu_id":"x","qty":1}]', 15000, '${sesi}', '${u.id.kasir1}', '2026-12-01 00:00:00', '2026-12-01 00:00:00')`];
    const dp = (p: object) => [`select draft_pos_tim(${lit(p)})`, (k: Konteks) => PT.draftPosTim(k, { p: p as never })] as const;
    const dasar = { outlet_id: o1, sesi_id: sesi, device_token: "rahasia-uji", pos_token: "token-uji" };
    const items = [{ menu_id: "m1", qty: 2, harga: 15000 }];
    const o = { abaikan: ABAIKAN, hasil: samarId };
    await banding("draft baru", "tablet", ...dp({ ...dasar, label: "Meja 7 panjang sekali ".repeat(5), kanal: "gofood", tipe: "take_away", pelanggan: "Andi", meja: "7", diskon: -5, items, total: 30000 }), { ...o, ...siap(tarik), harusOk: true });
    await banding("draft ubah", "tablet", ...dp({ ...dasar, id: DR, kanal: "langsung", tipe: "dine_in", items, total: 30000, diskon: 2000 }), { ...o, ...siap(tarik, draft), harusOk: true });
    await banding("draft batal (tablet ditolak)", "tablet", ...dp({ ...dasar, id: DR, aksi: "batal", alasan: "pelanggan pergi" }), { ...o, ...siap(tarik, draft) });
    await banding("draft item kosong", "tablet", ...dp({ ...dasar, items: [], total: 0 }), { ...o, ...siap(tarik) });
    await banding("draft kanal salah", "tablet", ...dp({ ...dasar, kanal: "warung", items, total: 1 }), { ...o, ...siap(tarik) });
    await banding("draft sesi salah", "tablet", ...dp({ ...dasar, sesi_id: "0d000000-0000-4000-8000-000000000009", items, total: 1 }), { ...o, ...siap(tarik) });
    await banding("draft id sudah selesai", "tablet", ...dp({ ...dasar, id: "0d000000-0000-4000-8000-000000000009", items, total: 1 }), { ...o, ...siap(tarik) });
  });
});
