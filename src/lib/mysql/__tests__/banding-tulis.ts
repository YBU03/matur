// Pembanding umum untuk RPC yang MENULIS data.
// Kedua sisi dijalankan dalam transaksi yang di-ROLLBACK. Sebelum & sesudah pemanggilan, SELURUH tabel aplikasi
// di-snapshot, lalu selisihnya (baris baru, terhapus, kolom berubah) dinormalkan dan dibandingkan.
// Karena semua tabel ikut dibandingkan, tulisan "nyasar" yang tidak ada di salah satu sisi ikut ketahuan.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { pesanGalat } from "../galat";

type Kol = { name: string; type: string; identity?: string; default?: string | null };
type Tabel = { pg: string; my: string; pk: string[]; kol: Kol[] };
type Baris = Record<string, unknown>;
export type Selisih = { baru: string[]; hapus: string[]; ubah: string[] };
export type HasilSisi = { hasil: unknown; galat: string | null; selisih: Selisih };

const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const katalog = JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/reports/katalog-postgres.json"), "utf8")).tables as {
  schema: string; table: string; constraints: { type: string; cols: string[] }[]; columns: Kol[];
}[];
const KOLOM_AKUN = ["id", "email", "encrypted_password", "email_confirmed_at", "banned_until", "raw_user_meta_data", "raw_app_meta_data", "deleted_at"];
/** Tabel yang sengaja tidak dibandingkan: sinyal realtime (M5, dikirim aplikasi setelah COMMIT). */
const ABAIKAN = new Set(["sinyal_dashboard", "sinyal_antrean_pos"]);

export const TABEL: Tabel[] = [
  ...katalog
    .map((t) => ({
      pg: `${t.schema}.${t.table}`,
      my: t.schema === "public" ? t.table : `${t.schema}__${t.table}`,
      pk: t.constraints.find((c) => c.type === "p")?.cols ?? t.columns.map((c) => c.name),
      kol: t.columns,
    }))
    .filter((t) => !ABAIKAN.has(t.my)),
  { pg: "auth.users", my: "akun", pk: ["id"], kol: KOLOM_AKUN.map((name) => ({ name, type: /_at$|until/.test(name) ? "timestamptz" : /meta/.test(name) ? "jsonb" : "text" })) },
];

const RE_WAKTU = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$/;

/** Nilai kanonik lintas database. `mulai` = awal uji: waktu sesudahnya dianggap "kini" (now()/clock) dan disamakan. */
function nilai(v: unknown, tipe: string, mulai: number, uuidBaru: Set<string>): unknown {
  if (v === null || v === undefined) return null;
  if (tipe === "boolean") return v === true || v === 1 || v === "1" || v === "t";
  if (/^(jsonb?|.*\[\])$/.test(tipe)) {
    const j = typeof v === "string" ? JSON.parse(v) : v;
    return normalJson(j, mulai, uuidBaru);
  }
  if (/^(numeric|integer|bigint|smallint|real|double precision)/.test(tipe)) return Number(v);
  if (/^timestamp/.test(tipe)) {
    const s = String(v);
    if (s === "infinity" || s.startsWith("9999-12-31")) return "<TAK_HINGGA>"; // PG 'infinity' ≙ nilai maksimum DATETIME MySQL
    const m = s.match(RE_WAKTU);
    if (!m) return s;
    const zona = !m[4] || m[4] === "Z" ? "Z" : m[4].length === 3 ? m[4] + ":00" : m[4];
    const t = new Date(`${m[1]}T${m[2]}${(m[3] ?? "").slice(0, 4)}${zona}`).getTime();
    const mikro = ((m[3] ?? ".").slice(1) + "000000").slice(0, 6);
    return t >= mulai - 2000 ? "<KINI>" : new Date(t).toISOString().slice(0, 19) + "." + mikro;
  }
  if (/^time/.test(tipe)) return String(v).replace(/\.(\d*?)0+$/, (_m, d: string) => (d ? `.${d}` : "")); // TIME(6) MySQL "08:00:00.000000" ≙ PG "08:00:00"
  const s = String(v);
  return uuidBaru.has(s) ? "<BARU>" : s;
}
function normalJson(j: unknown, mulai: number, uuidBaru: Set<string>): unknown {
  if (Array.isArray(j)) return j.map((x) => normalJson(x, mulai, uuidBaru));
  if (j && typeof j === "object") return Object.fromEntries(Object.keys(j).sort().map((k) => [k, normalJson((j as Baris)[k], mulai, uuidBaru)]));
  if (typeof j === "string") {
    if (uuidBaru.has(j)) return "<BARU>";
    if (RE_WAKTU.test(j) && j.length > 10) return nilai(j, "timestamptz", mulai, uuidBaru);
  }
  return j;
}

const RE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function semuaUuid(snap: Map<string, Baris[]>) {
  const s = new Set<string>();
  for (const rows of snap.values()) for (const r of rows) for (const m of JSON.stringify(r).matchAll(RE_UUID)) s.add(m[0]);
  return s;
}

function hitungSelisih(sebelum: Map<string, Baris[]>, sesudah: Map<string, Baris[]>, mulai: number, abaikanKolom: string[]): Selisih {
  const lama = semuaUuid(sebelum);
  const uuidBaru = new Set([...semuaUuid(sesudah)].filter((u) => !lama.has(u)));
  const out: Selisih = { baru: [], hapus: [], ubah: [] };
  for (const t of TABEL) {
    const a = sebelum.get(t.my) ?? [], b = sesudah.get(t.my) ?? [];
    const tipe = new Map(t.kol.map((c) => [c.name, c.type]));
    // kunci boolean (mis. pengaturan_gudang.id): PG true, MySQL 1
    const kunci = (r: Baris) => t.pk.map((c) => (tipe.get(c) === "boolean" && r[c] != null ? String(r[c] === true || r[c] === "t" || Number(r[c]) === 1) : String(r[c]))).join("|");
    // Kolom identity/serial (mis. log_aktivitas.id) bergantung urutan penghitung tiap database → tidak dibandingkan.
    // "tabel.kolom.a.b" = abaikan nilai bersarang a.b di kolom JSON (mis. sidik yang memuat id acak/waktu kini); akhiran "[]" = urutkan array itu saja.
    const jalur = abaikanKolom.filter((x) => x.startsWith(`${t.my}.`)).map((x) => x.slice(t.my.length + 1).split(".")).filter((x) => x.length > 1 || x[0].endsWith("[]"));
    const samarkan = (o: Baris) => { for (const [kol, ...j] of jalur) { if (!j.length) { const kk = kol.slice(0, -2); if (Array.isArray(o[kk])) o[kk] = [...(o[kk] as unknown[])].sort((p, q) => (JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)); continue; } let z = o[kol] as Baris | null; for (const kk of j.slice(0, -1)) z = z && typeof z === "object" ? (z[kk] as Baris | null) : null; const akhir = j[j.length - 1], urut = akhir.endsWith("[]"), kk = urut ? akhir.slice(0, -2) : akhir;
        if (z && typeof z === "object" && kk in z) z[kk] = urut && Array.isArray(z[kk]) ? [...(z[kk] as unknown[])].sort((p, q) => (JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)) : "<ABAIKAN>"; } return o; };
    const norm = (r: Baris) => samarkan(Object.fromEntries(t.kol.filter((c) => !abaikanKolom.includes(`${t.my}.${c.name}`) && !c.identity && !String(c.default ?? "").startsWith("nextval(")).map((c) => [c.name, nilai(r[c.name], tipe.get(c.name)!, mulai, uuidBaru)])));
    const ma = new Map(a.map((r) => [kunci(r), r])), mb = new Map(b.map((r) => [kunci(r), r]));
    for (const [k, r] of mb) {
      const lamaR = ma.get(k);
      if (!lamaR) { out.baru.push(`${t.my} ${JSON.stringify(norm(r))}`); continue; }
      const x = norm(lamaR), y = norm(r);
      const beda = Object.keys(y).filter((c) => JSON.stringify(x[c]) !== JSON.stringify(y[c]));
      if (beda.length) out.ubah.push(`${t.my}[${k}] ${beda.sort().map((c) => `${c}: ${JSON.stringify(x[c])} → ${JSON.stringify(y[c])}`).join("; ")}`);
    }
    for (const k of ma.keys()) if (!mb.has(k)) out.hapus.push(`${t.my}[${k}]`);
  }
  out.baru.sort(); out.ubah.sort(); out.hapus.sort();
  return out;
}

// ---------- PostgreSQL ----------
const pid = (s: string) => s.split(".").map((x) => `"${x}"`).join(".");
function snapshotPgSql(tag: string) {
  return TABEL.map((t) => {
    const kol = t.pg === "auth.users" ? `to_jsonb(x) - array(select k from jsonb_object_keys(to_jsonb(x)) k where k <> all(array[${KOLOM_AKUN.map((c) => `'${c}'`).join(",")}]))` : "to_jsonb(x)";
    return `select '@@${tag}\u001f${t.my}\u001f' || coalesce(jsonb_agg(${kol})::text, '[]') from ${pid(t.pg)} x;`;
  }).join("\n");
}

/** Jalankan `sql` (mis. "select fungsi(...)") di PG sebagai uid, catat hasil & selisih seluruh tabel. Selalu ROLLBACK. */
export function jalankanPg(uid: string | null, sql: string, opsi: { mulai: number; abaikanKolom?: string[]; peran?: "authenticated" | "anon" | "service_role"; siapkan?: string }): HasilSisi {
  const klaim = uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : opsi.peran === "service_role" ? JSON.stringify({ role: "service_role" }) : "";
  const skrip = `\\set ON_ERROR_STOP 0
begin;
${opsi.siapkan ? `${opsi.siapkan.replace(/;\s*$/, "")} \\g /dev/null` : ""}
${snapshotPgSql("A")}
select set_config('request.jwt.claims', '${klaim}', true), set_config('request.jwt.claim.sub', '${uid ?? ""}', true) \\g /dev/null
set local role ${opsi.peran ?? (uid ? "authenticated" : "anon")};
select '@@H\u001f' || coalesce(to_jsonb(h)::text, 'null') from (${sql.replace(/;\s*$/, "")}) h;
set constraints all immediate;
reset role;
${snapshotPgSql("B")}
rollback;`;
  const r = spawnSync(PG[0], [...PG.slice(1), "-At"], { input: skrip, encoding: "utf8", maxBuffer: 1 << 30 });
  const g = (r.stderr ?? "").match(/ERROR:\s+(.*)/)?.[1];
  const galat = g == null ? null : galatNormal(g);
  const sebelum = new Map<string, Baris[]>(), sesudah = new Map<string, Baris[]>();
  let hasil: unknown = null;
  for (const l of r.stdout.split("\n")) {
    if (!l.startsWith("@@")) continue;
    const [tag, a, b] = l.slice(2).split("\u001f");
    if (tag === "H") { const o = JSON.parse(a); hasil = o && typeof o === "object" ? Object.values(o)[0] : o; }
    else (tag === "A" ? sebelum : sesudah).set(a, JSON.parse(b));
  }
  if (galat) return { hasil: null, galat, selisih: { baru: [], hapus: [], ubah: [] } };
  return { hasil, galat: null, selisih: hitungSelisih(sebelum, sesudah, opsi.mulai, opsi.abaikanKolom ?? []) };
}

// ---------- MySQL ----------
async function snapshotMy(c: PoolConnection) {
  const m = new Map<string, Baris[]>();
  for (const t of TABEL) {
    const kol = t.kol.map((x) => "`" + x.name + "`").join(", ");
    const [rows] = await c.query<RowDataPacket[]>(`SELECT ${kol} FROM \`${t.my}\``);
    m.set(t.my, rows as Baris[]);
  }
  return m;
}

/** Jalankan port di MySQL dalam transaksi yang di-ROLLBACK, catat hasil & selisih. */
export async function jalankanMy(c: PoolConnection, fn: () => Promise<unknown>, opsi: { mulai: number; abaikanKolom?: string[]; siapkan?: () => Promise<unknown> }): Promise<HasilSisi> {
  await c.beginTransaction();
  try {
    await opsi.siapkan?.();
    const sebelum = await snapshotMy(c);
    await c.query("SAVEPOINT uji");
    let hasil: unknown = null, galat: string | null = null;
    try { hasil = await fn(); } catch (e) { galat = galatNormal(pesanGalat(e)); await c.query("ROLLBACK TO SAVEPOINT uji"); }
    if (galat) return { hasil: null, galat, selisih: { baru: [], hapus: [], ubah: [] } };
    const sesudah = await snapshotMy(c);
    return { hasil, galat: null, selisih: hitungSelisih(sebelum, sesudah, opsi.mulai, opsi.abaikanKolom ?? []) };
  } finally { await c.rollback(); }
}

/** Normalkan nilai hasil RPC (jsonb dari PG vs objek dari port) supaya bisa dibandingkan. */
export function hasilNormal(v: unknown, mulai: number): unknown {
  return normalJson(v === undefined ? null : JSON.parse(JSON.stringify(v)), mulai, new Set());
}

/** Samakan bagian pesan galat yang memang tidak tersedia di MySQL (nama tabel induk pada galat FK/not-null). */
export function galatNormal(s: string) {
  return s.replace(/ of relation "[^"]+" violates not-null/, " violates not-null").replace(/^update or delete on table "[^"]+" violates/, "update or delete violates");
}
