#!/usr/bin/env node
// Offline only. Financial numeric fields in both input files MUST be JSON strings.
import { readFile, writeFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reconcileRows } from "./lib/reconcile-rows.mjs";
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const privateRoot = path.join(root, "database/mysql/private");
function guarded(p) {
  const resolved = path.resolve(p);
  if (!resolved.startsWith(privateRoot + path.sep))
    throw new Error(
      "Input/output data must remain under database/mysql/private/.",
    );
  return resolved;
}
const [source, target, contract, output] = process.argv.slice(2);
if (!source || !target || !contract || !output)
  throw new Error(
    "Usage: node scripts/migration/reconcile-files.mjs SOURCE.json TARGET.json CONTRACT.json REPORT.json (all under database/mysql/private/)",
  );
const requestedPaths = [source, target, contract, output].map(guarded);
const canonicalRoot = await realpath(privateRoot);
const paths = await Promise.all(
  requestedPaths.map(async (p, i) =>
    i < 3
      ? realpath(p)
      : path.join(await realpath(path.dirname(p)), path.basename(p)),
  ),
);
if (paths.some((p) => !p.startsWith(canonicalRoot + path.sep)))
  throw new Error("Symlink escapes the private migration directory.");
if (new Set(paths).size !== paths.length)
  throw new Error("Input, contract and report paths must be distinct.");
const [a, b, options] = await Promise.all(
  paths.slice(0, 3).map(async (p) => JSON.parse(await readFile(p, "utf8"))),
);
if (!Array.isArray(a) || !Array.isArray(b))
  throw new Error("Source and target files must contain arrays.");
const report = reconcileRows(a, b, options);
await writeFile(paths[3], JSON.stringify(report, null, 2) + "\n", {
  flag: "wx",
  mode: 0o600,
});
console.log(
  JSON.stringify({
    sourceRows: report.sourceRows,
    targetRows: report.targetRows,
    matched: report.matched,
    issues: report.issues.length,
  }),
);
if (!report.matched) process.exitCode = 2;
