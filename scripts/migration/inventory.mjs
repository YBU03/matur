#!/usr/bin/env node
// Source-code inventory only: never opens env files, connects to a service, or copies business data.
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
async function files(dir) {
  const out = [];
  for (const d of await readdir(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const p = path.posix.join(dir, d.name);
    if (d.isDirectory()) out.push(...(await files(p)));
    else out.push(p);
  }
  return out.sort();
}
const refs = { rpc: {}, tables: {}, auth: {}, storage: {}, realtime: {} };
const sql = {
  tables: {},
  functions: {},
  rlsFiles: [],
  cronFiles: [],
  extensions: {},
};
const dynamic = [];
function add(map, key, file, line) {
  (map[key] ??= []).push({ file, line });
}
function matches(text, re, fn) {
  for (const m of text.matchAll(re))
    fn(m, 1 + text.slice(0, m.index).split("\n").length - 1);
}
const sourceFiles = (await files("src")).filter(
  (f) =>
    /\.[cm]?[jt]sx?$/.test(f) &&
    !/(?:__tests__|\.test\.|\.spec\.|\/zz\/)/.test(f),
);
for (const file of sourceFiles) {
  const text = await readFile(path.join(root, file), "utf8");
  matches(text, /\.rpc\(\s*["'`]([A-Za-z_][\w]*)["'`]/g, (m, line) =>
    add(refs.rpc, m[1], file, line),
  );
  matches(text, /\.from\(\s*["'`]([A-Za-z_][\w-]*)["'`]/g, (m, line) =>
    add(refs.tables, m[1], file, line),
  );
  matches(text, /\.auth\.([A-Za-z_]\w*)/g, (m, line) =>
    add(refs.auth, m[1], file, line),
  );
  matches(text, /\.storage\s*\.from\(\s*["'`]([\w-]+)["'`]/g, (m, line) =>
    add(refs.storage, m[1], file, line),
  );
  matches(text, /["'](postgres_changes|broadcast|presence)["']/g, (m, line) =>
    add(refs.realtime, m[1], file, line),
  );
  matches(text, /\.rpc\(\s*(?![\s"'`])([\w.]+)/g, (_m, line) =>
    dynamic.push({ kind: "dynamic_rpc", file, line }),
  );
}
const migrations = (await files("supabase/migrations")).filter((f) =>
  f.endsWith(".sql"),
);
for (const file of migrations) {
  const text = await readFile(path.join(root, file), "utf8");
  matches(
    text,
    /create\s+table\s+(?:if\s+not\s+exists\s+)?([\w.]+)/gi,
    (m, line) => add(sql.tables, m[1], file, line),
  );
  matches(
    text,
    /create\s+(?:or\s+replace\s+)?function\s+([\w.]+)/gi,
    (m, line) => add(sql.functions, m[1], file, line),
  );
  matches(
    text,
    /create\s+extension\s+(?:if\s+not\s+exists\s+)?["']?([\w]+)/gi,
    (m, line) => add(sql.extensions, m[1], file, line),
  );
  if (/row\s+level\s+security|create\s+policy/i.test(text))
    sql.rlsFiles.push(file);
  if (/cron\.schedule/i.test(text)) sql.cronFiles.push(file);
}
const functions = await files("supabase/functions");
const sorted = (o) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
for (const key of Object.keys(refs)) refs[key] = sorted(refs[key]);
for (const key of ["tables", "functions", "extensions"])
  sql[key] = sorted(sql[key]);
const report = {
  version: 1,
  scope:
    "Static candidate inventory; historical SQL, not current live catalog. Comments and removed objects may appear. from() also includes bucket names; dynamic/wrapped calls need manual review.",
  summary: {
    runtimeSourceFiles: sourceFiles.length,
    migrationFiles: migrations.length,
    literalRpcNames: Object.keys(refs.rpc).length,
    fromNames: Object.keys(refs.tables).length,
    historicalTableNames: Object.keys(sql.tables).length,
    historicalFunctionNames: Object.keys(sql.functions).length,
    dynamicRpcCandidates: dynamic.length,
  },
  references: refs,
  historicalSql: sql,
  dynamicRpcCandidates: dynamic,
  edgeFunctionDirectories: [
    ...new Set(functions.map((f) => f.split("/")[2])),
  ].sort(),
};
const out = path.join(root, "database/mysql/reports");
await mkdir(out, { recursive: true });
await writeFile(
  path.join(out, "source-inventory.json"),
  JSON.stringify(report, null, 2) + "\n",
);
const top = Object.entries(refs.rpc)
  .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  .slice(0, 25);
await writeFile(
  path.join(out, "source-inventory.md"),
  `# Inventaris sumber migrasi MySQL\n\nDihasilkan ulang: node scripts/migration/inventory.mjs\n\n${report.scope}\n\n${Object.entries(
    report.summary,
  )
    .map(([k, v]) => `- ${k}: ${v}`)
    .join(
      "\n",
    )}\n\n## Kandidat RPC paling banyak dirujuk\n\n| Nama | Referensi |\n|---|---:|\n${top.map(([k, v]) => `| ${k} | ${v.length} |`).join("\n")}\n\nDetail lokasi ada di source-inventory.json. Nama tidak menunjukkan berat query atau prioritas bisnis. Auth/RLS/storage/realtime dan SQL dinamis wajib ditinjau manual sebelum konversi.\n`,
);
console.log(JSON.stringify(report.summary));
