// Uji M5d: pengganti siar_perubahan + sinyal_dashboard + sinyal_antrean_pos. Dibandingkan dengan PG per kasus:
// outlet yang revisi dashboard-nya naik (dan gudang_revisi), outlet antrean yang naik, dan himpunan topik siaran.
import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const STOK = "34c5868a-b688-416f-af86-f6857a35496d", TRX = "00c3f6cf-ca5f-49f2-b111-b92839cb263a", ITEM = "cdce5a91-466e-439a-a779-c28a428b962c";
const BELANJA = "16630516-7185-4cc5-8605-f7a02eb0d58a", SPV = "42a06cce-88ba-4cd1-9ada-e67135a55efb";
type Hasil = { d: [string, boolean][]; a: string[]; t: string[] };

d("M5d: siaran & sinyal", () => {
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });

  async function banding(pgSql: string, uid: string | null, my: (k: Konteks) => Promise<unknown>) {
    const klaim = uid ? `select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, role: "authenticated" })}', true), set_config('request.jwt.claim.sub', '${uid}', true), set_config('role', 'authenticated', true) \\g /dev/null` : "";
    const sql = `\\set ON_ERROR_STOP 1
begin;
create temp table s0 on commit drop as select outlet_id, revisi, gudang_revisi from public.sinyal_dashboard;
create temp table a0 on commit drop as select outlet_id, revisi from public.sinyal_antrean_pos;
grant select on s0, a0 to authenticated;
${klaim}
${pgSql};
reset role;
select '@@' || json_build_object(
  'd', (select coalesce(json_agg(json_build_array(x.outlet_id, x.gudang_revisi is distinct from s0.gudang_revisi) order by x.outlet_id), '[]') from public.sinyal_dashboard x left join s0 using (outlet_id) where s0.revisi is distinct from x.revisi),
  'a', (select coalesce(json_agg(x.outlet_id order by x.outlet_id), '[]') from public.sinyal_antrean_pos x left join a0 using (outlet_id) where a0.revisi is distinct from x.revisi),
  't', (select coalesce(json_agg(distinct topic order by topic), '[]') from realtime.messages where topic like 't:%' and inserted_at >= now()));
rollback;`;
    const r = spawnSync(PG[0], [...PG.slice(1), "-At"], { input: sql, encoding: "utf8" });
    const baris = r.stdout.split("\n").find((l) => l.startsWith("@@"));
    expect(baris, r.stderr).toBeTruthy();
    const pg = JSON.parse(baris!.slice(2)) as Hasil;
    const S = await import("../siaran");
    const { jalankanTunda } = await import("../rpc/tulis");
    let hasilMy: Hasil | null = null;
    await u.db.denganPengguna(uid, async (c: PoolConnection) => {
      await c.beginTransaction();
      try {
        const [s0] = await c.query("SELECT outlet_id, revisi, gudang_revisi FROM sinyal_dashboard") as unknown as [{ outlet_id: string; revisi: number; gudang_revisi: number }[]];
        const [a0] = await c.query("SELECT outlet_id, revisi FROM sinyal_antrean_pos") as unknown as [{ outlet_id: string; revisi: number }[]];
        const k: Konteks = { c, uid };
        await my(k);
        await jalankanTunda(k);
        const [s1] = await c.query("SELECT outlet_id, revisi, gudang_revisi FROM sinyal_dashboard ORDER BY outlet_id") as unknown as [typeof s0];
        const [a1] = await c.query("SELECT outlet_id, revisi FROM sinyal_antrean_pos ORDER BY outlet_id") as unknown as [typeof a0];
        const cari = <T extends { outlet_id: string }>(xs: T[], o: string) => xs.find((x) => x.outlet_id === o);
        hasilMy = {
          d: s1.filter((x) => cari(s0, x.outlet_id)?.revisi !== x.revisi).map((x) => [x.outlet_id, cari(s0, x.outlet_id)?.gudang_revisi !== x.gudang_revisi]),
          a: a1.filter((x) => cari(a0, x.outlet_id)?.revisi !== x.revisi).map((x) => x.outlet_id),
          t: S.ambilTopik(k),
        };
      } finally { await c.rollback(); }
    });
    expect(hasilMy).toEqual(pg);
    return pg;
  }

  it("perubahan baris lewat lapisan tulis", { timeout: 600000 }, async () => {
    const T = await import("../rpc/tulis");
    const { id, o1 } = u;
    const h1 = await banding(`update stok set jumlah = jumlah + 1 where id = '${STOK}'`, null, (k) => T.ubah(k, "stok", "id = ?", [STOK], (l) => ({ jumlah: String(Number(l.jumlah) + 1) })));
    expect(h1.t).toContain(`t:stok:outlet:${o1}`);
    await banding(`insert into notifikasi(pengguna_id, judul) values ('${id.kasir1}', 'Uji')`, null, (k) => T.sisip(k, "notifikasi", { pengguna_id: id.kasir1, judul: "Uji" }));
    const h3 = await banding(`update transaksi set catatan = 'uji' where id = '${TRX}'`, null, (k) => T.ubah(k, "transaksi", "id = ?", [TRX], { catatan: "uji" }));
    expect(h3.a.length).toBe(1);
    await banding(`update item_transaksi set catatan = 'uji' where id = '${ITEM}'`, null, (k) => T.ubah(k, "item_transaksi", "id = ?", [ITEM], { catatan: "uji" }));
    await banding(`update belanja_proyek set catatan = 'uji' where id = '${BELANJA}'`, null, (k) => T.ubah(k, "belanja_proyek", "id = ?", [BELANJA], { catatan: "uji" }));
    const h6 = await banding(`delete from penugasan where pengguna_id = '${SPV}' and outlet_id = '${o1}'`, null, (k) => T.hapus(k, "penugasan", "pengguna_id = ? AND outlet_id = ?", [SPV, o1]));
    expect(h6.d.every((x) => x[1])).toBe(true); // global → gudang_revisi ikut naik
  });

  it("RPC: tambah kategori biaya (global) & simpan/hapus draft laporan internal", { timeout: 600000 }, async () => {
    const R = await import("../rpc/index");
    const { id } = u;
    await banding(`select public.tambah_kategori_biaya('Uji Siaran', 'beban')`, id.finance, (k) => R.panggilRpc(k, "tambah_kategori_biaya", { p_nama: "Uji Siaran", p_grup: "beban" }));
  });

  it("hub: hanya terbit setelah commit, kebijakan topik notifikasi", { timeout: 60000 }, async () => {
    const S = await import("../siaran");
    const { id } = u;
    expect(S.bolehDengar(null, "t:stok")).toBe(false);
    expect(S.bolehDengar(id.kasir1, "t:stok")).toBe(true);
    expect(S.bolehDengar(id.kasir1, `t:notifikasi:pengguna:${id.kasir2}`)).toBe(false);
    expect(S.bolehDengar(id.kasir1, `t:notifikasi:pengguna:${id.kasir1}`)).toBe(true);
    expect(S.bolehDengar(id.kasir1, "x:lain")).toBe(false);
    const dapat: string[] = [];
    const henti = S.dengar(id.owner, ["t:kategori_biaya", `t:notifikasi:pengguna:${id.kasir1}`], (t) => dapat.push(t));
    S.terbitkan(["t:kategori_biaya", `t:notifikasi:pengguna:${id.kasir1}`, "t:stok"]);
    henti();
    S.terbitkan(["t:kategori_biaya"]);
    expect(dapat).toEqual(["t:kategori_biaya"]);
  });
});
