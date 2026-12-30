// Fungsi akses PostgreSQL (punya_peran, boleh_outlet, pengelola_staf, …) untuk dipakai port RPC.
// Definisi sama dengan makro di scripts/migration/terjemah-kebijakan.mjs (yang sudah diuji 0 beda pada RLS).
import { satu, type Konteks } from "./dasar";

const AKTIF = "JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif'";
const ya = async (k: Konteks, sql: string, p: unknown[]) => Boolean(Number((await satu(k, `SELECT (${sql}) ok`, p))?.ok));

/** public.punya_peran(peran[]) */
export const punyaPeran = (k: Konteks, peran: string[]) =>
  k.uid ? ya(k, `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} WHERE t.pengguna_id = ? AND t.peran IN (?))`, [k.uid, peran]) : Promise.resolve(false);

/** public.boleh_outlet(o) */
export const bolehOutlet = (k: Konteks, o: string | null) =>
  k.uid ? ya(k, `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} LEFT JOIN outlet x ON x.id = ? WHERE t.pengguna_id = ? AND (t.outlet_id = ? OR (t.outlet_id IS NULL AND t.peran IN ('owner','finance','hrd','admin_pusat','admin_gudang')) OR (t.peran = 'manajer_area' AND t.area_id = x.area_id)))`, [o, k.uid, o]) : Promise.resolve(false);

/** public.pengelola_staf() */
export const pengelolaStaf = (k: Konteks) => punyaPeran(k, ["hrd", "admin_gudang"]);

/** public.staf_outlet(u): hanya kasir/barista, tanpa peran lain. */
export const stafOutlet = (k: Konteks, u: string) =>
  ya(k, "EXISTS (SELECT 1 FROM penugasan s WHERE s.pengguna_id = ? AND s.peran IN ('kasir','barista')) AND NOT EXISTS (SELECT 1 FROM penugasan s WHERE s.pengguna_id = ? AND s.peran NOT IN ('kasir','barista'))", [u, u]);

/** public.kelola_sdm(o) */
export async function kelolaSdm(k: Konteks, o: string | null) {
  if (await punyaPeran(k, ["owner", "hrd"])) return true;
  return Boolean(o) && ya(k, `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} WHERE t.pengguna_id = ? AND t.outlet_id = ? AND t.peran = 'spv')`, [k.uid, o]);
}
