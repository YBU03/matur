import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const source = JSON.parse(
  await readFile(
    path.join(root, "database/mysql/reports/source-inventory.json"),
    "utf8",
  ),
);
const active = JSON.parse(
  await readFile(
    path.join(root, "database/mysql/reports/active-catalog.json"),
    "utf8",
  ),
);
const rows = Object.keys(source.references.rpc)
  .sort()
  .map((name) => ({
    name,
    signatures: active.functions.filter(
      (f) => f[0] === "public" && f[1] === name,
    ),
  }));
await writeFile(
  path.join(root, "database/mysql/reports/rpc-readiness.md"),
  `# RPC aktif yang perlu pengganti MySQL\n\nTanggal metadata: ${active.captured_on}. Kehadiran fungsi bukan bukti kompatibilitas, izin, atau kesiapan MySQL. Seluruh status port masih **belum diimplementasikan**. Setiap overload, parameter default, return shape dan error contract harus diuji, termasuk pemanggilan dinamis di source-inventory.json.\n\n| RPC dari kode | Signature aktif public | Status port |\n|---|---:|---|\n${rows.map((r) => `| ${r.name} | ${r.signatures.length} | ${r.signatures.length ? "Belum diimplementasikan" : "Perlu telusur: tidak ada pada snapshot aktif"} |`).join("\n")}\n`,
);
console.log({
  literalRpc: rows.length,
  withoutActiveSignature: rows.filter((r) => !r.signatures.length).length,
});
