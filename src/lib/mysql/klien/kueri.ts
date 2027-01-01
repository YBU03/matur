// Pembangun kueri bergaya supabase-js/PostgREST di atas MySQL/MariaDB, supaya kode halaman & action tidak ditulis ulang.
// Perilaku yang ditiru: RLS (kebijakan.json), embed relasi (FK), filter, urutan NULL ala PostgreSQL,
// count, single/maybeSingle, insert/update/upsert/delete lewat tulis.ts (pengganti trigger) + siaran setelah COMMIT.
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { denganPengguna, transaksiPengguna } from "../db";
import { filterAkses } from "../akses";
import { pesanGalat } from "../galat";
import { GalatRpc, keUtcMikro, type Konteks } from "../rpc/dasar";
import { jalankanTunda, sisip, ubah, hapus } from "../rpc/tulis";
import { keJsonPg } from "../rpc/umum";
import { ambilTopik, buangTopik, terbitkan } from "../siaran";
import { cariRelasi, infoTabel, type Relasi } from "./skema";

export type GalatPg = { message: string; code: string; details: string | null; hint: string | null; name?: string };
export type Hasil<T = unknown> = { data: T | null; error: GalatPg | null; count: number | null; status: number; statusText: string };
type Baris = Record<string, unknown>;
type Frag = [string, unknown[]];
type Filter = (tabel: string) => Frag;

const NAMA = /^[a-z_][a-z0-9_]*$/;
const q = (s: string) => { if (!NAMA.test(s)) throw new GalatRpc(`column "${s}" does not exist`); return `\`${s}\``; };
const kol = (t: string, c: string) => `${q(t)}.${q(c)}`;

/** Nilai aplikasi → nilai MySQL sesuai tipe kolom PostgreSQL. */
export function keMysql(tipe: string | undefined, v: unknown): unknown {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!tipe) return v;
  if (/^timestamp/.test(tipe)) return v instanceof Date ? keUtcMikro(v.toISOString()) : keUtcMikro(v);
  if (tipe === "boolean") return v === true || v === "true" || v === "t" || v === 1 || v === "1" ? 1 : 0;
  if (tipe === "date") return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  if (/^(jsonb?|.*\[\])$/.test(tipe)) return typeof v === "object" ? v : JSON.stringify(v);
  return v;
}
const nilaiFilter = (tipe: string | undefined, v: unknown) => {
  const m = keMysql(tipe, v);
  return m !== null && typeof m === "object" ? JSON.stringify(m) : m;
};

function galat(e: unknown): GalatPg {
  const g = e as { errno?: number; kodePg?: string; message?: string; code?: string };
  const message = pesanGalat(e);
  const code = g.kodePg ?? ({ 1062: "23505", 4025: "23514", 3819: "23514", 1452: "23503", 1451: "23503", 1048: "23502" } as Record<number, string>)[g.errno ?? 0]
    ?? (/row-level security/.test(message) ? "42501" : e instanceof GalatRpc ? "P0001" : "XX000");
  return { message, code, details: null, hint: null };
}

// ---------------- filter ----------------
/** Filter jalur JSON PostgREST (kolom->a->>b): ->> dibandingkan sebagai teks, -> sebagai JSON. */
function kondisiJson(kolom: string, jalur: [string, string][], op: string, val: unknown): Filter {
  return (t) => {
    const tipe = infoTabel(t).kolom.get(kolom);
    if (!tipe) throw Object.assign(new Error(`column ${t}.${kolom} does not exist`), { kodePg: "42703" });
    const path = "$" + jalur.map(([, k]) => (/^\d+$/.test(k) ? `[${k}]` : `."${k}"`)).join("");
    const ex = `JSON_EXTRACT(${kol(t, kolom)}, '${path}')`;
    const teks = jalur[jalur.length - 1][0] === "->>";
    const c = teks ? `IF(JSON_TYPE(${ex}) = 'NULL', NULL, IF(JSON_TYPE(${ex}) = 'STRING', JSON_UNQUOTE(${ex}), CAST(${ex} AS CHAR)))` : ex;
    if (!teks) {
      if (op === "eq") return [`JSON_EQUALS(${c}, ?)`, [JSON.stringify(val)]];
      if (op === "is" && (val === null || val === "null")) return [`(${c} IS NULL OR JSON_TYPE(${c}) = 'NULL')`, []];
      throw new GalatRpc(`operator ${op} untuk kolom JSON ${kolom} belum didukung`);
    }
    switch (op) {
      case "eq": return [`${c} = ? COLLATE utf8mb4_bin`, [String(val)]];
      case "neq": return [`${c} <> ? COLLATE utf8mb4_bin`, [String(val)]];
      case "like": return [`${c} LIKE BINARY ?`, [String(val).replace(/\*/g, "%")]];
      case "ilike": return [`LOWER(${c}) LIKE LOWER(?)`, [String(val).replace(/\*/g, "%")]];
      case "is": if (val === null || val === "null") return [`${c} IS NULL`, []]; break;
      case "in": {
        const arr = Array.isArray(val) ? val : String(val).replace(/^\(|\)$/g, "").split(",").map((x) => x.trim().replace(/^"(.*)"$/, "$1"));
        return arr.length ? [`${c} COLLATE utf8mb4_bin IN (?)`, [arr.map(String)]] : ["FALSE", []];
      }
    }
    throw new GalatRpc(`operator ${op} untuk ${kolom}->> belum didukung`);
  };
}
function kondisi(kolom: string, op: string, val: unknown): Filter {
  const jj = kolom.match(/^([a-z_0-9]+)((?:->>?[a-z_0-9]+)+)$/);
  if (jj) return kondisiJson(jj[1], [...jj[2].matchAll(/(->>?)([a-z_0-9]+)/g)].map((m) => [m[1], m[2]] as [string, string]), op, val);
  return (t) => {
    const tipe = infoTabel(t).kolom.get(kolom);
    if (!tipe) throw Object.assign(new Error(`column ${t}.${kolom} does not exist`), { kodePg: "42703" });
    const c = kol(t, kolom), json = /^(jsonb?|.*\[\])$/.test(tipe);
    switch (op) {
      case "eq": return json ? [`JSON_EQUALS(${c}, ?)`, [JSON.stringify(val)]] : [`${c} = ?`, [nilaiFilter(tipe, val)]];
      case "neq": return [`${c} <> ?`, [nilaiFilter(tipe, val)]];
      case "gt": return [`${c} > ?`, [nilaiFilter(tipe, val)]];
      case "gte": return [`${c} >= ?`, [nilaiFilter(tipe, val)]];
      case "lt": return [`${c} < ?`, [nilaiFilter(tipe, val)]];
      case "lte": return [`${c} <= ?`, [nilaiFilter(tipe, val)]];
      case "like": return [`${c} LIKE BINARY ?`, [String(val).replace(/\*/g, "%")]];
      case "ilike": return [`LOWER(${c}) LIKE LOWER(?)`, [String(val).replace(/\*/g, "%")]];
      case "is": {
        const v = val === null || val === "null" ? "NULL" : val === true || val === "true" ? "TRUE" : val === false || val === "false" ? "FALSE" : null;
        if (!v) throw new GalatRpc(`invalid input for is: ${String(val)}`);
        return v === "NULL" ? [`${c} IS NULL`, []] : [`(${c} <=> ${v === "TRUE" ? 1 : 0})`, []];
      }
      case "in": {
        const arr = Array.isArray(val) ? val : String(val).replace(/^\(|\)$/g, "").split(",").map((x) => x.trim().replace(/^"(.*)"$/, "$1"));
        if (!arr.length) return ["FALSE", []];
        return [`${c} IN (${arr.map(() => "?").join(", ")})`, arr.map((x) => nilaiFilter(tipe, x))];
      }
      case "cs": case "contains": {
        const v = typeof val === "string" && /^\{.*\}$/.test(val) ? val.slice(1, -1).split(",").filter(Boolean) : val;
        return [`JSON_CONTAINS(${c}, ?)`, [JSON.stringify(v)]];
      }
      case "cd": case "containedBy": {
        const v = typeof val === "string" && /^\{.*\}$/.test(val) ? val.slice(1, -1).split(",").filter(Boolean) : val;
        return [`JSON_CONTAINS(?, ${c})`, [JSON.stringify(v)]];
      }
      case "ov": case "overlaps": {
        const v = Array.isArray(val) ? val : String(val).replace(/^[({]|[)}]$/g, "").split(",");
        return [`JSON_OVERLAPS(${c}, ?)`, [JSON.stringify(v)]];
      }
      default: throw new GalatRpc(`operator ${op} belum didukung`);
    }
  };
}
const tidak = (f: Filter): Filter => (t) => { const [s, p] = f(t); return [`NOT (${s})`, p]; };
const gabung = (fs: Filter[], sambung: "AND" | "OR"): Filter => (t) => {
  if (!fs.length) return [sambung === "AND" ? "TRUE" : "FALSE", []];
  const bag = fs.map((f) => f(t));
  return [`(${bag.map((b) => b[0]).join(` ${sambung} `)})`, bag.flatMap((b) => b[1])];
};

/** Pecah "a,b(c,d),e" pada koma tingkat atas (menghormati kurung & kutip). */
function pecah(s: string): string[] {
  const out: string[] = [];
  let d = 0, kutip = false, cur = "";
  for (const ch of s) {
    if (ch === '"') kutip = !kutip;
    if (!kutip && ch === "(") d++;
    if (!kutip && ch === ")") d--;
    if (!kutip && d === 0 && ch === ",") { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Sintaks logika PostgREST: "a.eq.1,and(b.gte.2,c.is.null),d.not.in.(x,y)". */
function parseLogika(s: string, sambung: "AND" | "OR"): Filter {
  return gabung(pecah(s).map((bagian) => {
    const m = bagian.match(/^(not\.)?(and|or)\((.*)\)$/);
    if (m) { const f = parseLogika(m[3], m[2] === "and" ? "AND" : "OR"); return m[1] ? tidak(f) : f; }
    const [kolom, ...sisa] = bagian.split(".");
    let neg = false;
    if (sisa[0] === "not") { neg = true; sisa.shift(); }
    const op = sisa.shift()!;
    let v: unknown = sisa.join(".");
    if (typeof v === "string" && /^".*"$/.test(v)) v = v.slice(1, -1);
    const f = kondisi(kolom, op, v);
    return neg ? tidak(f) : f;
  }), sambung);
}

// ---------------- select ----------------
type Item = { jenis: "*" } | { jenis: "kol"; nama: string; alias: string; jalur?: [string, string][] } | { jenis: "embed"; alias: string; rel: string; petunjuk: string[]; inner: boolean; anak: Item[] };

export function parseSelect(s: string): Item[] {
  return pecah(s.replace(/\s+/g, "")).map((x): Item => {
    if (x === "*") return { jenis: "*" };
    const m = x.match(/^(?:([a-z_0-9]+):)?([a-z_0-9]+)((?:![a-z_0-9]+)*)\(([\s\S]*)\)$/);
    if (m) {
      const petunjuk = m[3].split("!").filter(Boolean);
      const inner = petunjuk.includes("inner");
      return { jenis: "embed", alias: m[1] ?? m[2], rel: m[2], petunjuk: petunjuk.filter((p) => p !== "inner" && p !== "left"), inner, anak: parseSelect(m[4] || "*") };
    }
    // kolom JSON dengan jalur: alias:kolom->a->>b (-> = JSON, ->> = teks)
    const j = x.match(/^(?:([a-z_0-9]+):)?([a-z_0-9]+)((?:->>?[a-z_0-9]+)+)(?:::[a-z_0-9]+)?$/);
    if (j) {
      const jalur = [...j[3].matchAll(/(->>?)([a-z_0-9]+)/g)].map((m) => [m[1], m[2]] as [string, string]);
      return { jenis: "kol", nama: j[2], alias: j[1] ?? jalur[jalur.length - 1][1], jalur };
    }
    const k = x.match(/^(?:([a-z_0-9]+):)?([a-z_0-9]+)(?:::[a-z_0-9]+)?$/);
    if (!k) throw new GalatRpc(`select tidak didukung: ${x}`);
    return { jenis: "kol", nama: k[2], alias: k[1] ?? k[2] };
  });
}

function ikutiJalur(v: unknown, jalur: [string, string][]): unknown {
  let cur: unknown = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v;
  for (const [op, k] of jalur) {
    if (cur == null || typeof cur !== "object") return null;
    cur = Array.isArray(cur) ? (/^\d+$/.test(k) ? cur[Number(k)] : undefined) : (cur as Record<string, unknown>)[k];
    if (cur === undefined) return null;
    if (op === "->>") return cur == null ? null : typeof cur === "object" ? JSON.stringify(cur) : String(cur);
  }
  return cur ?? null;
}

/** Baris MySQL asli per objek hasil (untuk memasangkan embed) — di luar objek agar tetap objek polos bagi React. */
const MENTAH = new WeakMap<Baris, Baris>();

type OpsiLevel = { filter: Filter[]; urut: [string, boolean, boolean | undefined][]; batas?: number; lewati?: number };
const levelBaru = (): OpsiLevel => ({ filter: [], urut: [] });

type Embed = { item: Extract<Item, { jenis: "embed" }>; rel: Relasi };

async function pilih(c: PoolConnection, tabel: string, items: Item[], opsi: Map<string, OpsiLevel>, jalur: string, tambahan: Frag | null, cmd: "SELECT" | "UPDATE" | "DELETE" = "SELECT"): Promise<Baris[]> {
  const info = infoTabel(tabel);
  const lv = opsi.get(jalur) ?? levelBaru();
  const embeds: Embed[] = items.filter((i): i is Embed["item"] => i.jenis === "embed").map((item) => ({ item, rel: cariRelasi(tabel, item.rel, item.petunjuk) }));
  const semua = items.some((i) => i.jenis === "*");
  const perlu = new Set<string>(semua ? [...info.kolom.keys()] : items.flatMap((i) => (i.jenis === "kol" ? [i.nama] : [])));
  for (const e of embeds) for (const k of e.rel.arah === "ke_induk" ? e.rel.fk.kolom : e.rel.fk.refKolom) perlu.add(k);
  for (const k of perlu) if (!info.kolom.has(k)) throw Object.assign(new Error(`column ${tabel}.${k} does not exist`), { kodePg: "42703" });

  const where: string[] = [`(${filterAkses(tabel, "SELECT")})`];
  if (cmd !== "SELECT") where.push(`(${filterAkses(tabel, cmd)})`);
  const params: unknown[] = [];
  for (const f of lv.filter) { const [s, p] = f(tabel); where.push(s); params.push(...p); }
  if (tambahan) { where.push(tambahan[0]); params.push(...tambahan[1]); }
  // !inner: induk hanya bila ada anak yang lolos RLS + filter anak
  for (const e of embeds.filter((x) => x.item.inner)) {
    const sub = opsi.get(`${jalur}${e.item.alias}.`) ?? levelBaru();
    const t = e.rel.target;
    const [anakKol, indukKol] = e.rel.arah === "ke_induk" ? [e.rel.fk.refKolom, e.rel.fk.kolom] : [e.rel.fk.kolom, e.rel.fk.refKolom];
    const w = [`(${filterAkses(t, "SELECT")})`, ...anakKol.map((k, i) => `${kol(t, k)} = ${kol(tabel, indukKol[i])}`)];
    const p: unknown[] = [];
    for (const f of sub.filter) { const [s, pp] = f(t); w.push(s); p.push(...pp); }
    if (t === tabel) throw new GalatRpc("!inner pada relasi ke tabel sendiri belum didukung");
    where.push(`EXISTS (SELECT 1 FROM ${q(t)} WHERE ${w.join(" AND ")})`);
    params.push(...p);
  }
  const urut = lv.urut.map(([k, naik, nullDulu]) => {
    const nf = nullDulu ?? !naik; // PostgreSQL: ASC → NULLS LAST, DESC → NULLS FIRST
    return `(${kol(tabel, k)} IS NULL) ${nf ? "DESC" : "ASC"}, ${kol(tabel, k)} ${naik ? "ASC" : "DESC"}`;
  });
  const sql = `SELECT ${[...perlu].map((k) => kol(tabel, k)).join(", ")} FROM ${q(tabel)} WHERE ${where.join(" AND ")}${urut.length ? ` ORDER BY ${urut.join(", ")}` : ""}${lv.batas != null ? ` LIMIT ${Math.max(0, Math.trunc(lv.batas))}` : ""}${lv.lewati ? `${lv.batas == null ? " LIMIT 18446744073709551615" : ""} OFFSET ${Math.trunc(lv.lewati)}` : ""}`;
  const [rows] = await c.query<RowDataPacket[]>(sql, params);
  const mentah = rows as Baris[];

  // ambil anak/induk per embed dalam satu kueri IN (...) lalu pasangkan
  const lampiran = new Map<Embed, Map<string, Baris[]>>();
  for (const e of embeds) {
    const [kunciSini, kunciSana] = e.rel.arah === "ke_induk" ? [e.rel.fk.kolom, e.rel.fk.refKolom] : [e.rel.fk.refKolom, e.rel.fk.kolom];
    const kunciUnik = [...new Set(mentah.filter((r) => kunciSini.every((k) => r[k] != null)).map((r) => kunciSini.map((k) => r[k]).join("\u0000")))];
    const peta = new Map<string, Baris[]>();
    if (kunciUnik.length) {
      const t = e.rel.target;
      const daftar = kunciUnik.map((x) => x.split("\u0000"));
      const frag: Frag = kunciSana.length === 1
        ? [`${kol(t, kunciSana[0])} IN (${daftar.map(() => "?").join(", ")})`, daftar.map((d) => d[0])]
        : [`(${daftar.map(() => `(${kunciSana.map((k) => `${kol(t, k)} = ?`).join(" AND ")})`).join(" OR ")})`, daftar.flat()];
      const anakItems = e.item.anak.some((i) => i.jenis === "*") || kunciSana.every((k) => e.item.anak.some((i) => i.jenis === "kol" && i.nama === k))
        ? e.item.anak : [...e.item.anak, ...kunciSana.map((k) => ({ jenis: "kol" as const, nama: k, alias: `\u0000${k}` }))];
      const anak = await pilihMentah(c, t, anakItems, opsi, `${jalur}${e.item.alias}.`, frag);
      for (const a of anak) {
        const key = kunciSana.map((k) => a.__kunci[k]).join("\u0000");
        (peta.get(key) ?? peta.set(key, []).get(key)!).push(a.hasil);
      }
    }
    lampiran.set(e, peta);
  }
  return mentah.map((r) => {
    const j = keJsonPg(tabel, r);
    const out: Baris = {};
    for (const it of items) {
      if (it.jenis === "*") for (const k of info.kolom.keys()) { if (k in j) out[k] = j[k]; }
      else if (it.jenis === "kol") { if (!it.alias.startsWith("\u0000")) out[it.alias] = it.jalur ? ikutiJalur(j[it.nama], it.jalur) : (j[it.nama] ?? null); }
      else {
        const e = embeds.find((x) => x.item === it)!;
        const kunciSini = e.rel.arah === "ke_induk" ? e.rel.fk.kolom : e.rel.fk.refKolom;
        const daftar = kunciSini.some((k) => r[k] == null) ? [] : (lampiran.get(e)!.get(kunciSini.map((k) => r[k]).join("\u0000")) ?? []);
        out[it.alias] = e.rel.tunggal ? (daftar[0] ?? null) : daftar;
      }
    }
    MENTAH.set(out, r);
    return out;
  });
}
async function pilihMentah(c: PoolConnection, t: string, items: Item[], opsi: Map<string, OpsiLevel>, jalur: string, frag: Frag) {
  const hasil = await pilih(c, t, items, opsi, jalur, frag);
  return hasil.map((h) => ({ hasil: h, __kunci: MENTAH.get(h)! }));
}

// ---------------- pembangun ----------------
export type Ctx = { uid: () => Promise<string | null>; layanan?: boolean };

export class Kueri<T = unknown> implements PromiseLike<Hasil<T>> {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private items: Item[] = [{ jenis: "*" }];
  private kembali = false;
  private opsi = new Map<string, OpsiLevel>([["", levelBaru()]]);
  private hitung: "exact" | "planned" | "estimated" | null = null;
  private kepala = false;
  private tunggal: "single" | "maybe" | null = null;
  private baris: Baris[] = [];
  private set: Baris = {};
  private konflik: string[] | null = null;
  private abaikanDuplikat = false;
  private lempar = false;

  constructor(private ctx: Ctx, private tabel: string) {}

  private lv(jalur = "") { return this.opsi.get(jalur) ?? this.opsi.set(jalur, levelBaru()).get(jalur)!; }
  private tambah(kolom: string, f: (k: string) => Filter) {
    const i = kolom.lastIndexOf(".");
    if (i < 0) this.lv().filter.push(f(kolom));
    else this.lv(`${kolom.slice(0, i)}.`).filter.push(f(kolom.slice(i + 1)));
    return this;
  }

  select(kolom = "*", o: { count?: "exact" | "planned" | "estimated"; head?: boolean } = {}) {
    this.items = parseSelect(kolom);
    if (this.op !== "select") this.kembali = true;
    if (o.count) this.hitung = o.count;
    if (o.head) this.kepala = true;
    return this;
  }
  insert(v: Baris | Baris[], o: { count?: "exact" } = {}) { this.op = "insert"; this.baris = Array.isArray(v) ? v : [v]; if (o.count) this.hitung = o.count; return this; }
  upsert(v: Baris | Baris[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.op = "upsert"; this.baris = Array.isArray(v) ? v : [v];
    this.konflik = o.onConflict ? o.onConflict.split(",").map((x) => x.trim()) : null;
    this.abaikanDuplikat = !!o.ignoreDuplicates;
    return this;
  }
  update(v: Baris, o: { count?: "exact" } = {}) { this.op = "update"; this.set = v; if (o.count) this.hitung = o.count; return this; }
  delete(o: { count?: "exact" } = {}) { this.op = "delete"; if (o.count) this.hitung = o.count; return this; }

  eq(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "eq", v)); }
  neq(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "neq", v)); }
  gt(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "gt", v)); }
  gte(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "gte", v)); }
  lt(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "lt", v)); }
  lte(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "lte", v)); }
  like(k: string, v: string) { return this.tambah(k, (c) => kondisi(c, "like", v)); }
  ilike(k: string, v: string) { return this.tambah(k, (c) => kondisi(c, "ilike", v)); }
  is(k: string, v: null | boolean) { return this.tambah(k, (c) => kondisi(c, "is", v)); }
  in(k: string, v: readonly unknown[]) { return this.tambah(k, (c) => kondisi(c, "in", [...v])); }
  contains(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "cs", v)); }
  containedBy(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "cd", v)); }
  overlaps(k: string, v: unknown) { return this.tambah(k, (c) => kondisi(c, "ov", v)); }
  match(o: Baris) { for (const [k, v] of Object.entries(o)) this.eq(k, v); return this; }
  not(k: string, op: string, v: unknown) { return this.tambah(k, (c) => tidak(kondisi(c, op, v))); }
  filter(k: string, op: string, v: unknown) {
    const neg = op.startsWith("not.");
    return this.tambah(k, (c) => { const f = kondisi(c, neg ? op.slice(4) : op, v); return neg ? tidak(f) : f; });
  }
  or(s: string, o: { foreignTable?: string; referencedTable?: string } = {}) {
    const j = o.referencedTable ?? o.foreignTable;
    this.lv(j ? `${j}.` : "").filter.push(parseLogika(s, "OR"));
    return this;
  }
  order(k: string, o: { ascending?: boolean; nullsFirst?: boolean; foreignTable?: string; referencedTable?: string } = {}) {
    const j = o.referencedTable ?? o.foreignTable;
    this.lv(j ? `${j}.` : "").urut.push([k, o.ascending ?? true, o.nullsFirst]);
    return this;
  }
  limit(n: number, o: { foreignTable?: string; referencedTable?: string } = {}) { const j = o.referencedTable ?? o.foreignTable; this.lv(j ? `${j}.` : "").batas = n; return this; }
  range(a: number, b: number, o: { foreignTable?: string; referencedTable?: string } = {}) { const j = o.referencedTable ?? o.foreignTable; const l = this.lv(j ? `${j}.` : ""); l.lewati = a; l.batas = b - a + 1; return this; }
  single() { this.tunggal = "single"; return this as unknown as Kueri<T extends (infer U)[] ? U : T>; }
  maybeSingle() { this.tunggal = "maybe"; return this as unknown as Kueri<(T extends (infer U)[] ? U : T) | null>; }
  returns<U>() { return this as unknown as Kueri<U>; }
  abortSignal(_s?: AbortSignal) { return this; }
  throwOnError() { this.lempar = true; return this; }

  then<A = Hasil<T>, B = never>(ok?: ((v: Hasil<T>) => A | PromiseLike<A>) | null, gagal?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.jalankan().then(ok, gagal);
  }

  private async jalankan(): Promise<Hasil<T>> {
    const dbg = process.env.KLIEN_DEBUG ? `${this.tabel}.${this.op}#${Math.random().toString(36).slice(2, 6)}` : "";
    if (dbg) console.log("[klien] mulai", dbg);
    try { return await this.jalankan2(); } finally { if (dbg) console.log("[klien] selesai", dbg); }
  }
  private async jalankan2(): Promise<Hasil<T>> {
    let topik: string[] = [];
    try {
      const uid = await this.ctx.uid();
      const baca = this.op === "select";
      const kerja = async (c: PoolConnection) => {
        const k: Konteks = { c, uid, layanan: this.ctx.layanan } as Konteks;
        try {
          const r = baca ? await this.pilihData(c) : await this.tulis(k);
          if (!baca) { await jalankanTunda(k); topik = ambilTopik(k); }
          return r;
        } catch (e) { buangTopik(k); throw e; }
      };
      const { data, count } = baca ? await denganPengguna(uid, kerja) : await transaksiPengguna(uid, kerja);
      terbitkan(topik);
      let hasil: unknown = this.kepala ? null : data;
      if (this.tunggal && Array.isArray(data)) {
        if (data.length > 1 || (data.length === 0 && this.tunggal === "single")) {
          const e: GalatPg = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${data.length} rows`, hint: null };
          if (this.lempar) throw e;
          return { data: null, error: e, count, status: 406, statusText: "Not Acceptable" };
        }
        hasil = data[0] ?? null;
      }
      return { data: hasil as T, error: null, count, status: this.op === "insert" ? 201 : 200, statusText: "OK" };
    } catch (e) {
      if (this.lempar) throw e;
      const g = galat(e);
      if (!(e instanceof GalatRpc) && !(e as { errno?: number }).errno && !(e as { kodePg?: string }).kodePg) console.error("[klien-mysql]", this.tabel, this.op, e);
      return { data: null, error: g, count: null, status: 400, statusText: "Bad Request" };
    }
  }

  private async pilihData(c: PoolConnection): Promise<{ data: Baris[] | null; count: number | null }> {
    let count: number | null = null;
    if (this.hitung) {
      const lv = this.lv();
      const w = [`(${filterAkses(this.tabel, "SELECT")})`], p: unknown[] = [];
      for (const f of lv.filter) { const [s, pp] = f(this.tabel); w.push(s); p.push(...pp); }
      const [r] = await c.query<RowDataPacket[]>(`SELECT COUNT(*) n FROM ${q(this.tabel)} WHERE ${w.join(" AND ")}`, p);
      count = Number(r[0].n);
      if (this.kepala) return { data: null, count };
    }
    return { data: await pilih(c, this.tabel, this.items, this.opsi, "", null), count };
  }

  /** Baris hasil tulis diproyeksikan sesuai .select() (embed ikut). */
  private async proyeksi(c: PoolConnection, rows: Baris[]) {
    if (!this.kembali || !rows.length) return this.kembali ? [] : null;
    const pk = infoTabel(this.tabel).pk;
    const kunci = pk.length ? pk : Object.keys(rows[0]);
    const frag: Frag = [`(${rows.map(() => `(${kunci.map((x) => `${kol(this.tabel, x)} <=> ?`).join(" AND ")})`).join(" OR ")})`, rows.flatMap((r) => kunci.map((x) => r[x]))];
    const hasil = await pilih(c, this.tabel, this.items, new Map([["", levelBaru()], ...[...this.opsi].filter(([j]) => j !== "")]), "", frag);
    const urutan = new Map(rows.map((r, i) => [kunci.map((x) => String(r[x])).join("\u0000"), i]));
    return hasil.sort((a, b) => (urutan.get(kunci.map((x) => String(MENTAH.get(a)![x])).join("\u0000")) ?? 0) - (urutan.get(kunci.map((x) => String(MENTAH.get(b)![x])).join("\u0000")) ?? 0));
  }

  private konversi(b: Baris) {
    const info = infoTabel(this.tabel);
    const out: Baris = {};
    for (const [k, v] of Object.entries(b)) {
      if (v === undefined) continue;
      const tipe = info.kolom.get(k);
      if (!tipe) throw Object.assign(new Error(`Could not find the '${k}' column of '${this.tabel}' in the schema cache`), { kodePg: "PGRST204" });
      out[k] = keMysql(tipe, v);
    }
    return out;
  }

  private async cekCheck(k: Konteks, cmd: "INSERT" | "UPDATE", rows: Baris[]) {
    if (this.ctx.layanan || !rows.length) return;
    const pk = infoTabel(this.tabel).pk;
    for (const r of rows) {
      const [x] = await k.c.query<RowDataPacket[]>(`SELECT (${filterAkses(this.tabel, cmd, "check")}) ok FROM ${q(this.tabel)} WHERE ${pk.map((p) => `${kol(this.tabel, p)} <=> ?`).join(" AND ")}`, pk.map((p) => r[p]));
      if (!Number(x[0]?.ok)) throw Object.assign(new Error(`new row violates row-level security policy for table "${this.tabel}"`), { kodePg: "42501" });
    }
  }

  private whereTulis(cmd: "UPDATE" | "DELETE"): Frag {
    const w = this.ctx.layanan ? [] : [`(${filterAkses(this.tabel, "SELECT")})`, `(${filterAkses(this.tabel, cmd)})`];
    const p: unknown[] = [];
    for (const f of this.lv().filter) { const [s, pp] = f(this.tabel); w.push(s); p.push(...pp); }
    return [w.length ? w.join(" AND ") : "TRUE", p];
  }

  private async tulis(k: Konteks): Promise<{ data: Baris[] | null; count: number | null }> {
    const info = infoTabel(this.tabel);
    const tanpaId = !info.kolom.has("id");
    let hasil: Baris[] = [];
    if (this.op === "insert") {
      for (const b of this.baris) hasil.push(await sisip(k, this.tabel, this.konversi(b), { tanpaId }));
      await this.cekCheck(k, "INSERT", hasil);
    } else if (this.op === "upsert") {
      const kunci = this.konflik ?? info.pk;
      for (const b0 of this.baris) {
        const b = this.konversi(b0);
        const ada = kunci.every((x) => b[x] != null)
          ? (await k.c.query<RowDataPacket[]>(`SELECT 1 FROM ${q(this.tabel)} WHERE ${kunci.map((x) => `${kol(this.tabel, x)} = ?`).join(" AND ")} LIMIT 1`, kunci.map((x) => b[x])))[0].length > 0
          : false;
        if (!ada) { const r = await sisip(k, this.tabel, b, { tanpaId }); await this.cekCheck(k, "INSERT", [r]); hasil.push(r); continue; }
        if (this.abaikanDuplikat) continue;
        const w = [`${kunci.map((x) => `${kol(this.tabel, x)} = ?`).join(" AND ")}`];
        if (!this.ctx.layanan) w.push(`(${filterAkses(this.tabel, "SELECT")})`, `(${filterAkses(this.tabel, "UPDATE")})`);
        const set = Object.fromEntries(Object.entries(b).filter(([x]) => !kunci.includes(x)));
        const r = await ubah(k, this.tabel, w.join(" AND "), kunci.map((x) => b[x]), set, info.pk.length ? info.pk : "id");
        if (!r.length) throw Object.assign(new Error(`new row violates row-level security policy for table "${this.tabel}"`), { kodePg: "42501" });
        await this.cekCheck(k, "UPDATE", r);
        hasil.push(...r);
      }
    } else if (this.op === "update") {
      const [w, p] = this.whereTulis("UPDATE");
      hasil = await ubah(k, this.tabel, w, p, this.konversi(this.set), info.pk.length ? info.pk : "id");
      await this.cekCheck(k, "UPDATE", hasil);
    } else {
      const [w, p] = this.whereTulis("DELETE");
      hasil = await hapus(k, this.tabel, w, p, info.pk.length ? info.pk : "id");
    }
    const count = this.hitung ? hasil.length : null;
    if (this.op === "delete") {
      // baris sudah terhapus: proyeksikan dari salinan (tanpa embed)
      return { data: this.kembali ? hasil.map((r) => { const j = keJsonPg(this.tabel, r); return this.items.some((i) => i.jenis === "*") ? j : Object.fromEntries(this.items.flatMap((i) => (i.jenis === "kol" ? [[i.alias, j[i.nama] ?? null]] : []))); }) : null, count };
    }
    return { data: await this.proyeksi(k.c, hasil), count };
  }
}
