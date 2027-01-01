// Terjemahkan galat constraint MySQL ke pesan PostgreSQL yang selama ini dilihat aplikasi/pengguna,
// supaya penanganan galat di aplikasi (dan teks yang tampil) tidak berubah setelah pindah database.
import { readFileSync } from "node:fs";
import path from "node:path";

type Kendala = { tabelPg: string; nama: string; jenis: string };
let PETA: Map<string, Kendala> | null = null;
function peta() {
  if (PETA) return PETA;
  const kat = JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/reports/katalog-postgres.json"), "utf8")).tables as
    { schema: string; table: string; constraints?: { name: string; type: string }[] }[];
  PETA = new Map();
  for (const t of kat) {
    const my = t.schema === "public" ? t.table : `${t.schema}__${t.table}`;
    for (const c of t.constraints ?? []) {
      const k: Kendala = { tabelPg: t.table, nama: c.name, jenis: c.type };
      if (c.type === "c") PETA.set(`${my}_${c.name}`.slice(0, 64), k);
      else if (c.type === "p") PETA.set(`${my}.PRIMARY`, k);
      else PETA.set(`${my}.${c.name.slice(0, 64)}`, k), PETA.set(c.name.slice(0, 64), k);
    }
  }
  return PETA;
}

/** Kembalikan pesan bergaya PostgreSQL bila `e` adalah galat constraint MySQL; selain itu pesan asli. */
export function pesanGalat(e: unknown): string {
  const g = e as { errno?: number; message?: string; sqlMessage?: string };
  const m = g.sqlMessage ?? g.message ?? String(e);
  switch (g.errno) {
    case 4025: // MariaDB: CONSTRAINT `x` failed for `db`.`t`
    case 3819: { // MySQL: Check constraint 'x' is violated.
      const n = m.match(/CONSTRAINT `([^`]+)`/)?.[1] ?? m.match(/'([^']+)'/)?.[1] ?? "";
      const k = peta().get(n);
      return k ? `new row for relation "${k.tabelPg}" violates check constraint "${k.nama}"` : m;
    }
    case 1062: { // MySQL: Duplicate entry 'v' for key 'tabel.kunci'; MariaDB: … for key 'kunci' (tanpa tabel)
      const n = m.match(/for key '([^']+)'/)?.[1] ?? "";
      const k = peta().get(n);
      // indeks unik parsial (006_unik_parsial.sql) memakai nama indeks PG apa adanya
      return n ? `duplicate key value violates unique constraint "${k?.nama ?? n.split(".").pop()}"` : m;
    }
    case 1048: { // Column 'c' cannot be null
      const c = m.match(/Column '([^']+)'/)?.[1];
      return c ? `null value in column "${c}" violates not-null constraint` : m;
    }
    case 1452: { // Cannot add or update a child row: a foreign key constraint fails (`db`.`t`, CONSTRAINT `fk` …)
      const [, t, fk] = m.match(/`[^`]+`\.`([^`]+)`, CONSTRAINT `([^`]+)`/) ?? [];
      return fk ? `insert or update on table "${t.replace(/^.*__/, "")}" violates foreign key constraint "${fk}"` : m;
    }
    case 1451: { // Cannot delete or update a parent row: … (`db`.`anak`, CONSTRAINT `fk` …)
      const [, t, fk] = m.match(/`[^`]+`\.`([^`]+)`, CONSTRAINT `([^`]+)`/) ?? [];
      return fk ? `update or delete violates foreign key constraint "${fk}" on table "${t.replace(/^.*__/, "")}"` : m;
    }
    default:
      return m;
  }
}
