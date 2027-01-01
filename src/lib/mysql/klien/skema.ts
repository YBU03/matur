// Metadata tabel public dari katalog PostgreSQL (tipe kolom, PK, FK, unik) untuk adaptor klien bergaya PostgREST.
import { readFileSync } from "node:fs";
import path from "node:path";

export type Fk = { nama: string; tabel: string; kolom: string[]; ref: string; refKolom: string[] };
export type InfoTabel = { kolom: Map<string, string>; pk: string[]; fk: Fk[]; unik: string[][] };

let CACHE: Map<string, InfoTabel> | null = null;

function muat() {
  if (CACHE) return CACHE;
  type K = { schema: string; table: string; columns: { name: string; type: string }[]; indexes: { cols: string[]; unique: boolean; partial: boolean; expr: boolean }[];
    constraints: { name: string; type: string; cols: string[]; ref_table: string | null; ref_cols: string[] | null; ref_schema: string | null }[] };
  const kat = JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/reports/katalog-postgres.json"), "utf8")).tables as K[];
  CACHE = new Map();
  for (const t of kat.filter((x) => x.schema === "public")) {
    const c = t.constraints ?? [];
    CACHE.set(t.table, {
      kolom: new Map(t.columns.map((x) => [x.name, x.type])),
      pk: c.find((x) => x.type === "p")?.cols ?? [],
      fk: c.filter((x) => x.type === "f" && x.ref_schema === "public").map((x) => ({ nama: x.name, tabel: t.table, kolom: x.cols, ref: x.ref_table!, refKolom: x.ref_cols! })),
      unik: [...c.filter((x) => x.type === "p" || x.type === "u").map((x) => x.cols), ...(t.indexes ?? []).filter((i) => i.unique && !i.partial && !i.expr).map((i) => i.cols)],
    });
  }
  return CACHE;
}

export function infoTabel(tabel: string): InfoTabel {
  const t = muat().get(tabel);
  if (!t) throw Object.assign(new Error(`relation "public.${tabel}" does not exist`), { kodePg: "42P01" });
  return t;
}
export const adaTabel = (tabel: string) => muat().has(tabel);

/** Relasi embed PostgREST: many-to-one (objek) atau one-to-many (larik; objek bila kolom FK unik). */
export type Relasi = { fk: Fk; arah: "ke_induk" | "ke_anak"; tunggal: boolean; target: string };

export function cariRelasi(asal: string, nama: string, petunjuk: string[]): Relasi {
  const a = infoTabel(asal);
  // `kolom_fk(...)` — embed memakai nama kolom FK sebagai target (many-to-one)
  const lewatKolom = a.fk.find((f) => f.kolom.length === 1 && f.kolom[0] === nama);
  if (lewatKolom && !adaTabel(nama)) return { fk: lewatKolom, arah: "ke_induk", tunggal: true, target: lewatKolom.ref };
  const target = nama;
  const t = infoTabel(target);
  const cocok = (f: Fk) => !petunjuk.length || petunjuk.some((h) => f.nama === h || f.kolom.includes(h));
  const calon: Relasi[] = [];
  // self-reference dengan petunjuk kolom = one-to-many (anak), sesuai PostgREST
  if (asal !== target) for (const f of a.fk.filter((f) => f.ref === target && cocok(f))) calon.push({ fk: f, arah: "ke_induk", tunggal: true, target });
  for (const f of t.fk.filter((f) => f.ref === asal && cocok(f))) {
    const unik = t.unik.some((u) => u.length === f.kolom.length && u.every((x) => f.kolom.includes(x)));
    calon.push({ fk: f, arah: "ke_anak", tunggal: unik, target });
  }
  if (!calon.length) throw Object.assign(new Error(`Could not find a relationship between '${asal}' and '${nama}' in the schema cache`), { kodePg: "PGRST200" });
  if (calon.length > 1) throw Object.assign(new Error(`Could not embed because more than one relationship was found for '${asal}' and '${nama}'`), { kodePg: "PGRST201" });
  return calon[0];
}
