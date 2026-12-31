// Uji pembanding M3b: gudang — pergerakan, forecast, buffer, dokumen gudang, laporan laba gudang.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const B1 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e", B2 = "cc5d622b-5b12-4901-a634-48f5edf8f8c8", B3 = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
const KD = "d842e625-bc26-43c3-b6c6-0cb9ba449c61", KS = "8975526e-3c6a-4efb-9ff0-3267aa89260e";
const I1 = "0d000000-0000-4000-8000-000000000701", I2 = "0d000000-0000-4000-8000-000000000702", I3 = "0d000000-0000-4000-8000-000000000703";
const GM = (n: number) => `0d000000-0000-4000-8000-0000000007${String(n).padStart(2, "0")}`;

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/gudang_internal\.hpp_kiriman/g, "gudang_internal__hpp_kiriman")); },
  };
}
const urut = (...kunci: string[]) => (h: unknown) => {
  if (!h || typeof h !== "object") return h;
  const x = { ...(h as Record<string, unknown>) };
  for (const kk of kunci) if (Array.isArray(x[kk])) x[kk] = [...(x[kk] as unknown[])].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  return x;
};

d("M3b: gudang (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, pgArgs: string) => [`select ${nama}(${pgArgs})`, (k: Konteks) => R.panggilRpc(k, nama, args)] as const;
  const mut = (n: number, o: string | null, bahan: string, jml: string, jenis: string, t: string, ref: string | null = null) =>
    `insert into mutasi_stok(id, mode, outlet_id, bahan_id, jumlah, jenis, ref_id, keterangan, hpp_gudang, created_at) values ('${GM(n)}', 'asli', ${o ? `'${o}'` : "null"}, '${bahan}', ${jml}, '${jenis}', ${ref ? `'${ref}'` : "null"}, 'uji', 1250.5, '${t}')`;

  it("pergerakan & forecast", { timeout: T }, async () => {
    const { banding, o1, o2 } = u;
    const fx = fixture([
      `insert into stok(id, mode, outlet_id, bahan_id, jumlah) values ('${GM(1)}', 'asli', null, '${B1}', 800), ('${GM(2)}', 'asli', null, '${B2}', 15.5)`,
      mut(11, null, B1, "1000", "pembelian", "2026-10-03 02:00:00"), mut(12, null, B1, "-150", "kiriman_keluar", "2026-11-10 20:00:00", KD), mut(13, null, B1, "-50", "waste", "2026-12-01 01:00:00"),
      mut(14, null, B2, "15.5", "opname", "2026-12-14 18:00:00"), mut(15, null, B2, "-2", "transfer_keluar", "2026-12-20 03:00:00"), mut(16, null, B2, "2", "koreksi", "2026-12-29 03:00:00"),
      mut(17, o1, B3, "-4.5", "marketing", "2026-11-20 03:00:00"), mut(18, o2, B3, "-1", "void", "2026-12-02 03:00:00"),
    ]);
    const per = urut("periode");
    for (const siapa of ["owner", "finance", "gudang", "spv", null] as const) {
      for (const [aw, ak, g] of [["2026-10-01", "2026-12-31", "bulan"], ["2026-11-01", "2026-12-31", "minggu"], ["2026-12-01", "2026-12-31", "hari"], ["2026-01-01", "2026-12-31", "hari"], ["2026-12-31", "2026-12-01", "hari"], ["2026-12-01", "2026-12-31", "tahun"]]) {
        await banding(`pergerakan ${siapa} ${g} ${aw}`, siapa, ...rpc("pergerakan_stok_gudang", { p_awal: aw, p_akhir: ak, p_grain: g }, `'${aw}', '${ak}', '${g}'`), { ...fx, hasil: per });
      }
    }
    const bln = urut("bulan");
    for (const [siapa, o, b] of [["owner", null, 3], ["finance", o1, 12], ["gudang", o2, 1], ["owner", null, 0], ["owner", null, 13], ["kasir1", null, 3]] as const) {
      await banding(`forecast ${siapa} ${o} ${b}`, siapa, ...rpc("forecast_stok", { p_outlet: o, p_bulan: b }, `${o ? `'${o}'` : "null"}, ${b}`), { ...fx, hasil: bln });
    }
  });

  it("buffer & dokumen gudang", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([]);
    const bf = (v: unknown) => rpc("atur_buffer_forecast", { p_persen: v }, v == null ? "null" : String(v));
    await banding("buffer", "gudang", ...bf(12.345), { ...fx, harusOk: true });
    await banding("buffer 0", "owner", ...bf(0), { ...fx, harusOk: true });
    await banding("buffer lebih", "owner", ...bf(201), fx);
    await banding("buffer null", "owner", ...bf(null), fx);
    await banding("buffer finance", "finance", ...bf(5), fx);
    const dk = (al: string | null, logo: string | null, v: number | null, j: (string | null)[] | null, tel: string | null) =>
      rpc("atur_dokumen_gudang_lengkap", { p_alamat: al, p_logo: logo, p_versi: v, p_judul: j, p_telepon: tel },
        `${al == null ? "null" : `'${al}'`}, ${logo == null ? "null" : `'${logo}'`}, ${v ?? "null"}, ${j == null ? "null" : `array[${j.map((x) => (x == null ? "null" : `'${x}'`)).join(", ")}]::text[]`}, ${tel == null ? "null" : `'${tel}'`}`);
    const J = [" Dibuat ", "Diperiksa", "Dikirim", "Diterima"];
    await banding("dokumen", "gudang", ...dk("  Jl. Uji Coba No. 1 Purbalingga  ", null, 0, J, " 0812-3456 "), { ...fx, harusOk: true });
    await banding("dokumen versi", "owner", ...dk("Jl. Uji Coba No. 1", null, 5, J, "08123456"), fx);
    await banding("dokumen alamat", "owner", ...dk("pendek", null, 0, J, "08123456"), fx);
    await banding("dokumen judul 3", "owner", ...dk("Jl. Uji Coba No. 1", null, 0, J.slice(0, 3), "08123456"), fx);
    await banding("dokumen judul null", "owner", ...dk("Jl. Uji Coba No. 1", null, 0, ["a", null, "c", "d"], "08123456"), fx);
    await banding("dokumen judul panjang", "owner", ...dk("Jl. Uji Coba No. 1", null, 0, ["x".repeat(41), "b", "c", "d"], "08123456"), fx);
    await banding("dokumen telepon", "owner", ...dk("Jl. Uji Coba No. 1", null, 0, J, "123"), fx);
    await banding("dokumen logo", "owner", ...dk("Jl. Uji Coba No. 1", `logo/${GM(99)}.png`, 0, J, "08123456"), fx);
    await banding("dokumen finance", "finance", ...dk("Jl. Uji Coba No. 1", null, 0, J, "08123456"), fx);
  });

  it("laporan laba gudang", { timeout: T }, async () => {
    const { banding, o1, id } = u;
    // basis_dokumen: md5 teks jsonb [[id, trim_scale(qty), harga], …] urut id
    const basis = createHash("md5").update(`[["${I1}", 9.5, 1500], ["${I2}", 4, 2000]]`).digest("hex");
    const fx = fixture([
      `insert into item_kiriman(id, kiriman_id, bahan_id, nama, satuan, konversi, qty, harga, qty_diterima) values ('${I1}', '${KD}', '${B1}', 'Gula', 'kg', 1, 10, 1500, 9.5), ('${I2}', '${KD}', '${B2}', 'Susu', 'l', 1, 4.000, 2000, null), ('${I3}', '${KS}', '${B3}', 'Kopi', 'kg', 1, 3, 9000, null)`,
      `update penerimaan_kiriman set items = '[{"id":"${I3}","baik":2.5},{"id":"${I1}","baik":0}]' where kiriman_id = '${KS}'`,
      `update penerimaan_kiriman set items = '[]' where kiriman_id <> '${KS}'`,
      `delete from penerimaan_kiriman where kiriman_id = '${KD}'`,
      `insert into gudang_internal.hpp_kiriman(item_id, hpp) values ('${I1}', 1100.25)`,
      `insert into biaya_gudang(id, request_id, tanggal, jumlah, keterangan, outlet_id, dibuat_oleh, created_at) values ('${GM(31)}', '${GM(32)}', '2026-12-29', 50000, 'ongkir', '${o1}', '${id.gudang}', '2026-12-29 03:00:00'), ('${GM(33)}', '${GM(34)}', '2026-12-28', 7000, 'parkir', null, '${id.gudang}', '2026-12-28 03:00:00')`,
      `insert into invoice_penyesuaian_gudang(kiriman_id, nilai, keterangan, versi) values ('${KD}', -2500, 'diskon', 1)`,
      `insert into dokumen_kiriman_gudang(kiriman_id, jenis, isi, terbit, versi) values ('${KD}', 'invoice', '{}', '{"basis":"${basis}","baris":{"a":{"diskon":1000,"pajak":110.5},"b":{"diskon":"250"}}}', 1)`,
      mut(41, null, B1, "-3", "waste", "2026-12-29 03:00:00"), mut(42, null, B2, "1.5", "opname", "2026-12-30 03:00:00"),
    ]);
    const lap = urut("rows", "mutasi", "invoice", "dokumen");
    const lb = (aw: string, ak: string, o: string | null, b: string | null) => rpc("laporan_laba_gudang", { p_awal: aw, p_akhir: ak, p_outlet: o, p_bahan: b }, `'${aw}', '${ak}', ${o ? `'${o}'` : "null"}, ${b ? `'${b}'` : "null"}`);
    for (const siapa of ["owner", "finance", "gudang", "hrd", null] as const) await banding(`laba ${siapa}`, siapa, ...lb("2026-12-01", "2026-12-31", null, null), { ...fx, hasil: lap });
    await banding("laba outlet", "owner", ...lb("2026-12-01", "2026-12-31", o1, null), { ...fx, hasil: lap });
    await banding("laba bahan", "owner", ...lb("2026-12-01", "2026-12-31", null, B1), { ...fx, hasil: lap });
    await banding("laba periode", "owner", ...lb("2025-01-01", "2026-12-31", null, null), fx);
    await banding("laba basis beda", "owner", ...lb("2026-12-01", "2026-12-31", null, null), { hasil: lap, pg: fx.pg + `;\nupdate item_kiriman set harga = 1600 where id = '${I1}'`,
      my: async (c: PoolConnection) => { await fx.my(c); await c.query(`update item_kiriman set harga = 1600 where id = '${I1}'`); } });
    await banding("laba items objek", "owner", ...lb("2026-12-01", "2026-12-31", null, null), fixture([`update penerimaan_kiriman set items = '{}'`]));
  });
});
