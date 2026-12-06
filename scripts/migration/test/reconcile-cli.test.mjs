import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  unlink,
  rmdir,
  symlink,
  stat,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
test("CLI keeps reports private, never overwrites inputs, and returns mismatch status", async () => {
  const base = path.join(root, "database/mysql/private");
  await mkdir(base, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(path.join(base, "qa-"));
  const files = ["a.json", "b.json", "contract.json", "report.json"];
  const p = files.map((f) => path.join(dir, f));
  try {
    await writeFile(
      p[0],
      JSON.stringify([{ id: "fixture", total: "28073805.81" }]),
    );
    await writeFile(
      p[1],
      JSON.stringify([{ id: "fixture", total: "28073805.82" }]),
    );
    await writeFile(
      p[2],
      JSON.stringify({ key: "id", decimalFields: ["total"] }),
    );
    const run = (args) =>
      spawnSync(
        process.execPath,
        [path.join(root, "scripts/migration/reconcile-files.mjs"), ...args],
        { encoding: "utf8" },
      );
    const r = run(p);
    assert.equal(r.status, 2, r.stderr);
    assert.equal(JSON.parse(await readFile(p[3], "utf8")).matched, false);
    assert.equal((await stat(p[3])).mode & 0o777, 0o600);
    assert.ok(!r.stdout.includes("28073805"));
    assert.notEqual(run(p).status, 0);
    assert.notEqual(run([p[0], p[1], p[2], p[0]]).status, 0);
    const escape = path.join(dir, "outside.json");
    await symlink(path.join(root, "package.json"), escape);
    try {
      assert.notEqual(
        run([escape, p[1], p[2], path.join(dir, "should-not-exist.json")])
          .status,
        0,
      );
    } finally {
      await unlink(escape);
    }
  } finally {
    for (const file of p) await unlink(file).catch(() => {});
    await rmdir(dir);
  }
});
