// Uji pembanding M5b-2: maintenance, mode hemat, skema outlet, sidik dashboard.
import { afterAll, beforeAll, describe, it } from "vitest";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;

d("M5b-2: pengaturan (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("pengaturan", { timeout: T }, async () => {
    const { banding, o1 } = u;
    const ok = { harusOk: true };
    await banding("maintenance on", "owner", ...rpc("atur_maintenance", { p_aktif: true, p_pesan: "  Sedang upgrade  " }), ok);
    await banding("maintenance pesan kosong", "adminpusat", ...rpc("atur_maintenance", { p_aktif: false, p_pesan: "   " }), ok);
    await banding("maintenance hrd", "hrd", ...rpc("atur_maintenance", { p_aktif: true, p_pesan: "x" }), {});
    const sm = rpc("status_maintenance", {});
    for (const s of ["owner", "kasir1", "anon"]) await banding(`status maintenance ${s}`, s, ...sm, {});
    const mh = (p: unknown) => rpc("atur_mode_hemat", { p });
    await banding("hemat", "owner", ...mh({ aktif: false, menit: 15, tenang_mulai: 1, tenang_selesai: 5, keluar_menit: 0 }), ok);
    await banding("hemat teks", "adminpusat", ...mh({ aktif: true, menit: " 20 ", tenang_mulai: "0", tenang_selesai: 23 }), ok);
    await banding("hemat tanpa aktif", "owner", ...mh({ menit: 10, tenang_mulai: 2, tenang_selesai: 6 }), ok);
    await banding("hemat aktif teks", "owner", ...mh({ aktif: "true", menit: 10, tenang_mulai: 2, tenang_selesai: 6 }), {});
    await banding("hemat aktif null", "owner", ...mh({ aktif: null, menit: 10, tenang_mulai: 2, tenang_selesai: 6 }), {});
    await banding("hemat menit", "owner", ...mh({ aktif: true, menit: 1, tenang_mulai: 2, tenang_selesai: 6 }), {});
    await banding("hemat menit desimal", "owner", ...mh({ aktif: true, menit: 10.5, tenang_mulai: 2, tenang_selesai: 6 }), {});
    await banding("hemat jam", "owner", ...mh({ aktif: true, menit: 10, tenang_mulai: 24, tenang_selesai: 6 }), {});
    await banding("hemat jam null", "owner", ...mh({ aktif: true, menit: 10, tenang_selesai: 30 }), {});
    await banding("hemat keluar", "owner", ...mh({ aktif: true, menit: 10, tenang_mulai: 2, tenang_selesai: 6, keluar_menit: 241 }), {});
    await banding("hemat hrd", "hrd", ...mh({ aktif: true, menit: 10, tenang_mulai: 2, tenang_selesai: 6 }), {});
    for (const s of ["owner", "kasir1", "anon"]) await banding(`setelan hemat ${s}`, s, ...rpc("setelan_mode_hemat", {}), {});
    await banding("setelan hemat sebagian", "owner", ...rpc("setelan_mode_hemat", {}), { pg: `update perusahaan set mode_hemat = '{"menit":30}'`, my: async (c) => { await c.query(`update perusahaan set mode_hemat = '{"menit":30}'`); } });
    const sk = (o: string, s: string | null) => rpc("atur_skema_outlet", { p_outlet: o, p_skema: s }, { p_outlet: "uuid", p_skema: "uuid" });
    await banding("skema null", "finance", ...sk(o1, null), ok);
    await banding("skema tidak ada", "owner", ...sk(o1, "0e000000-0000-4000-8000-000000000999"), {});
    await banding("skema outlet tidak ada", "owner", ...sk("0e000000-0000-4000-8000-000000000999", null), {});
    await banding("skema kasir", "kasir1", ...sk(o1, null), {});
    for (const s of ["owner", "kasir1", "mitra", "pemantau", "marketing", "anon"]) await banding(`sidik ${s}`, s, ...rpc("sidik_dashboard", {}), {});
  });
});
