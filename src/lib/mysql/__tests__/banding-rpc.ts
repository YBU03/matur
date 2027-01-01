// Pembungkus uji pembanding RPC: jalankan ekspresi SQL di PG dan port di MySQL (dengan cek hak EXECUTE), bandingkan
// galat, hasil, dan selisih seluruh tabel. Dipakai uji M1/M2.
import { expect } from "vitest";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import bcrypt from "bcryptjs";
import { hasilNormal, jalankanMy, jalankanPg } from "./banding-tulis";
import type { Konteks } from "../rpc/dasar";

export const lit = (v: unknown) => (v == null ? "null" : typeof v === "object" ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
export const hashBf = (x: string) => bcrypt.hashSync(x, 4).replace(/^\$2b\$/, "$2a$");
const UUIDX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** Samarkan id baru (uuid acak) pada hasil fungsi. */
export const samarId = (h: unknown) => JSON.parse(JSON.stringify(h ?? null).replace(UUIDX, "<UUID>"));
export const ABAIKAN_DASAR = ["akun.encrypted_password", "matur_internal__pos_pin.pin_hash", "matur_internal__pos_pin.secret_id",
  "matur_internal__pos_outlet_akses.password_hash", "matur_internal__pos_outlet_akses.password_secret_id", "pos_kas_internal__aturan_shift.pin_hash", "pos_kas_internal__aturan_shift.pin_secret_id"];

export type OpsiBanding = { harusOk?: boolean; urutkanHasil?: boolean; pg?: string; my?: (c: PoolConnection) => Promise<unknown>; abaikan?: string[]; hasil?: (h: unknown) => unknown };

export async function siapkanUji(url: string) {
  process.env.MYSQL_SSL ??= "sandbox";
  process.env.MATOER_KUNCI_RAHASIA ??= Buffer.alloc(32, 7).toString("base64"); // kunci uji, bukan produksi
  const db = await import("../db");
  const R = await import("../rpc/index");
  db.ambilPool(url);
  const p = db.ambilPool();
  const id: Record<string, string> = {};
  const [u] = await p.query<RowDataPacket[]>("SELECT id, email FROM pengguna");
  for (const r of u) id[String(r.email).split("@")[0]] = r.id;
  const [o] = await p.query<RowDataPacket[]>("SELECT id, nama FROM outlet ORDER BY nama");
  const o1 = o.find((x) => x.nama === "Ruma Kopiaksa")!.id as string, o2 = o.find((x) => x.nama === "Ruma Outlet 2")!.id as string;

  async function banding(nama: string, siapa: string | null, pgSql: string, my: (k: Konteks) => Promise<unknown>, opsi: OpsiBanding = {}) {
    const layanan = siapa === "layanan"; // service_role (tugas terjadwal / fungsi server)
    const uid = siapa && !layanan ? id[siapa] : null;
    const mulai = Date.now();
    const abaikanKolom = [...ABAIKAN_DASAR, ...(opsi.abaikan ?? [])];
    const a = jalankanPg(uid, pgSql, { mulai, abaikanKolom, siapkan: opsi.pg, peran: layanan ? "service_role" : undefined });
    const fn = pgSql.match(/^select (?:coalesce\(json_agg\(x(?: order by x)?\), '\[\]'\) from (?:\(select \* from )?|\* from )?(\w+)\(/)![1];
    const b = await db.denganPengguna(uid, (c) => jalankanMy(c, async () => {
      if (!layanan && !R.bolehEksekusi(fn, uid)) throw new Error(`permission denied for function ${fn}`);
      return my({ c, uid, layanan });
    }, { mulai, abaikanKolom, siapkan: opsi.my ? () => opsi.my!(c) : undefined }));
    expect(b.galat, `${nama}: galat`).toBe(a.galat);
    if (opsi.harusOk) { // skenario sukses harus benar-benar sukses (bukan sama-sama galat)
      expect(a.galat, `${nama}: PG harus sukses`).toBeNull();
      expect(JSON.stringify(a.hasil ?? null), `${nama}: hasil tanpa error`).not.toMatch(/^\{"error"/);
    }
    const ubahH = opsi.hasil ?? ((h: unknown) => h);
    let ha = ubahH(hasilNormal(a.hasil, mulai)), hb = ubahH(hasilNormal(b.hasil, mulai));
    if (ha === "" && hb === null) hb = "";
    if (opsi.urutkanHasil && Array.isArray(ha) && Array.isArray(hb)) { ha = [...ha].map((x) => JSON.stringify(x)).sort(); hb = [...hb].map((x) => JSON.stringify(x)).sort(); }
    expect(hb, `${nama}: hasil`).toEqual(ha);
    for (const j of ["baru", "ubah", "hapus"] as const) expect(b.selisih[j].join("\n"), `${nama}: selisih ${j}`).toBe(a.selisih[j].join("\n"));
    return { a, b };
  }
  return { db, p, id, o1, o2, banding };
}
