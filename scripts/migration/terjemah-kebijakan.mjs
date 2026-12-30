#!/usr/bin/env node
// M1: terjemahkan RLS PostgreSQL (pg_policies) menjadi filter SQL MySQL yang dipakai service backend.
// Tanpa stored function (aman untuk MySQL shared hosting): fungsi akses (boleh_outlet, punya_peran, …) diekspansi inline
// menjadi subquery. Pengguna aktif dibaca dari variabel sesi @uid (service: `SET @uid = ?` setiap ambil koneksi).
// Output: database/mysql/akses/kebijakan.json + reports/kebijakan-akses.md
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { namaTabel } from "./generate-mysql-ddl.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

let nomorAlias = 0;
/** Ganti alias pendek (t,u,x,s,g,lb) di template makro dengan alias unik supaya tidak membayangi alias kebijakan/argumen. */
function unik(sql) {
  const n = ++nomorAlias;
  return sql.replace(/\b(FROM|JOIN) (\w+) (t|u|x|s|g|lb)\b/g, (_, kw, tb, a) => `${kw} ${tb} ${a}_${n}`)
    .replace(/\b(t|u|x|s|g|lb)\.(\w+)/g, (m, a, c) => `${a}_${n}.${c}`);
}
// ---------- helper macros (definisi disalin 1:1 dari fungsi PostgreSQL) ----------
const peranList = (lit) => {
  const m = lit.match(/^'\{([^}]*)\}'(::peran\[\])?$/);
  if (!m) throw new Error(`daftar peran tidak dikenal: ${lit}`);
  return m[1].split(",").map((p) => `'${p.trim()}'`).join(",");
};
const AKTIF = "JOIN pengguna u ON u.id = t.pengguna_id AND u.status = 'aktif'";
const punya = (roles) => `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} WHERE t.pengguna_id = @uid AND t.peran IN (${roles}))`;
const MAKRO = {
  "punya_peran": ([p]) => punya(peranList(p)),
  "peran_di_outlet": ([o, p]) => {
    const r = peranList(p);
    const tablet = /'kasir'|'barista'/.test(r) ? " OR t.peran = 'tablet'" : "";
    return `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} WHERE t.pengguna_id = @uid AND t.outlet_id = (${o}) AND (t.peran IN (${r})${tablet}))`;
  },
  "boleh_outlet": ([o]) => `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} LEFT JOIN outlet x ON x.id = (${o}) WHERE t.pengguna_id = @uid AND (t.outlet_id = (${o}) OR (t.outlet_id IS NULL AND t.peran IN ('owner','finance','hrd','admin_pusat','admin_gudang')) OR (t.peran = 'manajer_area' AND t.area_id = x.area_id)))`,
  "admin_proyek": () => punya("'owner','admin_pusat'"),
  "proyek_outlet": ([p]) => `(SELECT outlet_id FROM proyek WHERE id = (${p}))`,
  "boleh_proyek": ([p]) => `(${MAKRO.admin_proyek([])} OR ${MAKRO.boleh_outlet([MAKRO.proyek_outlet([p])])})`,
  "gudang_pusat": () => punya("'owner','admin_pusat','admin_gudang'"),
  "kelola_gaji": () => punya("'owner','hrd'"),
  "kelola_sdm": ([o]) => `(${punya("'owner','hrd'")} OR ${MAKRO.peran_di_outlet([o, "'{spv}'"])})`,
  "pengelola_staf": () => punya("'hrd','admin_gudang'"),
  "staf_outlet": ([u]) => `(EXISTS (SELECT 1 FROM penugasan s WHERE s.pengguna_id = (${u}) AND s.peran IN ('kasir','barista')) AND NOT EXISTS (SELECT 1 FROM penugasan s WHERE s.pengguna_id = (${u}) AND s.peran NOT IN ('kasir','barista')))`,
  "punya_slip": ([p]) => `EXISTS (SELECT 1 FROM slip_gaji s WHERE s.penggajian_id = (${p}) AND s.pengguna_id = @uid)`,
  "gaji_final": ([p]) => `EXISTS (SELECT 1 FROM penggajian g WHERE g.id = (${p}) AND g.status = 'final')`,
  "gudang_internal.boleh": ([tulis]) => {
    const t = (tulis ?? "false").trim();
    const fin = t === "true" ? "" : " OR t.peran = 'finance'";
    return `EXISTS (SELECT 1 FROM penugasan t ${AKTIF} WHERE t.pengguna_id = @uid AND (t.peran IN ('owner','admin_pusat','admin_gudang')${fin}))`;
  },
  "operasional_boleh": ([o, j]) => {
    const jenis = j.replace(/::text$/, "");
    const pusat = jenis === "'kiriman'" ? "'owner','admin_pusat','admin_gudang','finance'" : "'owner','admin_pusat','finance'";
    return `(@uid IS NOT NULL AND (${punya(pusat)} OR ${MAKRO.peran_di_outlet([o, "'{kasir,barista,spv}'"])}))`;
  },
  "stok_outlet_internal.pusat": () => `(@uid IS NOT NULL AND ${punya("'owner','admin_pusat','admin_gudang'")})`,
  "stok_outlet_internal.lihat": ([o]) => `(@uid IS NOT NULL AND (${MAKRO["stok_outlet_internal.pusat"]([])} OR (${punya("'finance','hrd','spv','manajer_area'")} AND ${MAKRO.boleh_outlet([o])})))`,
  "laporan_lanjut_internal.pusat": () => `(@uid IS NOT NULL AND ${punya("'owner','admin_pusat','finance'")})`,
  "laporan_lanjut_internal.boleh": ([l]) => `(@uid IS NOT NULL AND EXISTS (SELECT 1 FROM laporan_bulanan lb WHERE lb.id = (${l}) AND lb.mode = 'asli' AND lb.deleted_at IS NULL AND (${MAKRO["laporan_lanjut_internal.pusat"]([])} OR (${MAKRO.peran_di_outlet(["lb.outlet_id", "'{mitra}'"])} AND lb.mitra_disetujui AND lb.mitra_buka_at <= UTC_TIMESTAMP(6)) OR (${punya("'manajer_area'")} AND ${MAKRO.boleh_outlet(["lb.outlet_id"])}))))`,
  "marketing_internal.boleh_master_biaya": () => `(NOT ${punya("'marketing'")} OR ${punya("'owner','admin_pusat','finance','hrd','admin_gudang','manajer_area','spv','kasir','barista','tablet','mitra','pic'")})`,
  "now": () => "UTC_TIMESTAMP(6)",
};

// ---------- tiny expression rewriter ----------
function cocokKurung(s, i) { // s[i] === '('
  let d = 0, q = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === "'") { if (q && s[j + 1] === "'") { j++; continue; } q = !q; }
    if (q) continue;
    if (c === "(") d++; else if (c === ")" && --d === 0) return j;
  }
  throw new Error("kurung tidak seimbang: " + s);
}
function pisahArg(s) {
  const out = []; let d = 0, q = false, a = 0;
  for (let j = 0; j < s.length; j++) {
    const c = s[j];
    if (c === "'") { if (q && s[j + 1] === "'") { j++; continue; } q = !q; }
    if (q) continue;
    if (c === "(" || c === "[") d++; else if (c === ")" || c === "]") d--;
    else if (c === "," && d === 0) { out.push(s.slice(a, j).trim()); a = j + 1; }
  }
  if (s.trim()) out.push(s.slice(a).trim());
  return out;
}
const KATA = new Set(["and","or","not","null","is","in","true","false","select","from","where","exists","as","case","when","then","else","end","interval","day","hour","minute","utc_timestamp","json_extract","json_unquote","json_contains","json_quote","now"]);
/** Kolom tanpa kualifikasi di argumen fungsi akses = kolom tabel kebijakan (seperti di PostgreSQL) → beri nama tabel. */
function kualifikasi(arg, info) {
  if (!info?.kolom) return arg;
  const tb = namaTabel(info.schema, info.table);
  return arg.replace(/'(?:[^']|'')*'|@\w+|\b[a-z_][a-z0-9_]*\b(?!\s*\()/gi, (tok, off, all) => {
    if (tok[0] === "'" || tok[0] === "@" || KATA.has(tok.toLowerCase())) return tok;
    if (all[off - 1] === "." || all[off - 1] === "_") return tok;
    return info.kolom.includes(tok) ? `${tb}.${tok}` : tok;
  });
}
export function terjemah(expr, tabelInfo) {
  let s = expr;
  s = s.replace(/\(\s*SELECT auth\.uid\(\) AS uid\)/g, "@uid").replace(/auth\.uid\(\)/g, "@uid");
  // ekspansi makro (paling dalam dulu, via rekursi pada argumen)
  const rx = /\b([a-z_]+\.[a-z_]+|[a-z_]+)\(/g;
  let m, hasil = "", posisi = 0;
  while ((m = rx.exec(s))) {
    const nama = m[1];
    const buka = m.index + nama.length;
    if (!MAKRO[nama]) continue;
    const tutup = cocokKurung(s, buka);
    const args = pisahArg(s.slice(buka + 1, tutup)).map((a) => terjemah(a, tabelInfo));
    const asli = args.map((a) => kualifikasi(a, tabelInfo));
    // literal (daftar peran, 'kiriman', true/false) dibaca makro; argumen kolom diganti penanda dulu supaya alias-nya tidak ikut diubah unik()
    const literal = (a) => /^'.*'(::[\w\[\]]+)?$|^(true|false)$/.test(a);
    const tpl = unik(MAKRO[nama](asli.map((a, i) => (literal(a) ? a : `\u0001${i}\u0001`))));
    hasil += s.slice(posisi, m.index) + tpl.replace(/\u0001(\d+)\u0001/g, (_, i) => asli[Number(i)]);
    posisi = tutup + 1; rx.lastIndex = posisi;
  }
  s = hasil + s.slice(posisi);
  // operator & cast
  s = s.replace(/\((\w+) ->> '(\w+)'(::text)?\)/g, "JSON_UNQUOTE(JSON_EXTRACT($1, '$.$2'))");
  s = s.replace(/\(@uid = ANY \((\w+)\)\)/g, "JSON_CONTAINS($1, JSON_QUOTE(@uid))");
  s = s.replace(/(\w+) = ANY \(ARRAY\[([^\]]*)\]\)/g, (_, c, arr) => `${c} IN (${arr})`);
  s = s.replace(/'(\d+) (day|days|hour|hours|minute|minutes)'::interval/g, (_, n, u) => `INTERVAL ${n} ${u.replace(/s$/, "").toUpperCase()}`);
  s = s.replace(/::(text|peran|uuid|boolean|mode_data)(\[\])?/g, "");
  s = s.replace(/\bpublic\./g, "");
  // tabel skema lain di subquery: skema.tabel → skema__tabel
  s = s.replace(/\b([a-z_]+_internal)\.([a-z_]+)\b(?!\()/g, "$1__$2");
  // referensi kolom berkualifikasi nama tabel kebijakan (skema non-public)
  if (tabelInfo && tabelInfo.schema !== "public") s = s.replace(new RegExp(`\\b${tabelInfo.table}\\.`, "g"), `${namaTabel(tabelInfo.schema, tabelInfo.table)}.`);
  if (/::|\bANY\b|\bARRAY\b|auth\.|[a-z_]+\.[a-z_]+\(/i.test(s)) throw new Error("sisa sintaks PostgreSQL: " + s.slice(0, 200));
  return s;
}

function main() {
  const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
  const r = spawnSync(PG[0], [...PG.slice(1), "-At"], { input: `select json_agg(json_build_object('schema',schemaname,'table',tablename,'nama',policyname,'cmd',cmd,'permissive',permissive,'using',qual,'check',with_check) order by schemaname,tablename,policyname) from pg_policies where schemaname='public' or schemaname like '%\\_internal';`, encoding: "utf8" });
  const pol = JSON.parse(r.stdout);
  const katalog = JSON.parse(readFileSync(resolve(root, "database/mysql/reports/katalog-postgres.json"), "utf8")).tables;
  const out = {}, gagal = [];
  for (const t of katalog) if (t.rls) out[namaTabel(t.schema, t.table)] = { rls: true, kebijakan: [] };
  for (const p of pol) {
    const nama = namaTabel(p.schema, p.table);
    try {
      p.kolom = katalog.find((t) => t.schema === p.schema && t.table === p.table).columns.map((c) => c.name);
      out[nama].kebijakan.push({ nama: p.nama, cmd: p.cmd, permissive: p.permissive === "PERMISSIVE", using: p.using ? terjemah(p.using, p) : null, check: p.check ? terjemah(p.check, p) : null, asli_using: p.using, asli_check: p.check });
    } catch (e) { gagal.push({ tabel: nama, kebijakan: p.nama, error: e.message }); }
  }
  mkdirSync(resolve(root, "database/mysql/akses"), { recursive: true });
  writeFileSync(resolve(root, "database/mysql/akses/kebijakan.json"), JSON.stringify(out, null, 2) + "\n");
  const tanpa = Object.entries(out).filter(([, v]) => !v.kebijakan.length).map(([k]) => k);
  console.log(JSON.stringify({ tabel_rls: Object.keys(out).length, kebijakan: pol.length, diterjemahkan: pol.length - gagal.length, gagal: gagal.length, tabel_tertutup: tanpa.length }));
  for (const g of gagal) console.log("✗", g.tabel, g.kebijakan, g.error.slice(0, 300));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();

/** Filter WHERE untuk perintah tertentu: OR semua permissive, AND semua restrictive (perilaku RLS PostgreSQL). Tanpa kebijakan → tolak. */
export function filter(kebijakanTabel, cmd, bagian = "using") {
  const k = kebijakanTabel.kebijakan.filter((x) => x.cmd === cmd || x.cmd === "ALL").map((x) => ({ ...x, expr: bagian === "check" ? (x.check ?? x.using) : x.using })).filter((x) => x.expr != null);
  const per = k.filter((x) => x.permissive).map((x) => `(${x.expr})`);
  const res = k.filter((x) => !x.permissive).map((x) => `(${x.expr})`);
  if (!per.length) return "FALSE";
  return [`(${per.join(" OR ")})`, ...res].join(" AND ");
}
