import { compareDecimal, decimal, sumDecimals } from "./exact-decimal.mjs";
/** Compare explicit fields by stable source ID, never by name or array position. No I/O. */
export function reconcileRows(
  source,
  target,
  { key, decimalFields = [], exactFields = [] },
) {
  if (
    !key ||
    !Array.isArray(decimalFields) ||
    !Array.isArray(exactFields) ||
    (!decimalFields.length && !exactFields.length) ||
    new Set([...decimalFields, ...exactFields]).size !==
      decimalFields.length + exactFields.length ||
    [...decimalFields, ...exactFields].includes(key)
  )
    throw new Error("Configure a distinct stable key.");
  const index = (rows) => {
    const map = new Map();
    for (const row of rows) {
      const id = row[key];
      if (typeof id !== "string" || !id)
        throw new Error("Missing stable source key.");
      if (map.has(id)) throw new Error("Duplicate source key: " + id);
      map.set(id, row);
    }
    return map;
  };
  const a = index(source),
    b = index(target),
    issues = [];
  for (const [id, row] of a) {
    const next = b.get(id);
    if (!next) {
      issues.push({ id, kind: "missing_target" });
      continue;
    }
    for (const field of decimalFields) {
      const x = row[field],
        y = next[field];
      if (x === null && y === null) continue;
      if (x === null || y === null) {
        issues.push({ id, field, kind: "decimal_null_mismatch" });
        continue;
      }
      if (!compareDecimal(x, y))
        issues.push({ id, field, kind: "decimal_mismatch" });
    }
    for (const field of exactFields) {
      const x = row[field],
        y = next[field];
      if (
        ![x, y].every(
          (v) =>
            v === null ||
            ["string", "boolean"].includes(typeof v) ||
            (typeof v === "number" && Number.isSafeInteger(v)),
        )
      )
        throw new TypeError("Exact fields must be explicit scalar values.");
      if (x !== y) issues.push({ id, field, kind: "value_mismatch" });
    }
  }
  for (const id of b.keys())
    if (!a.has(id)) issues.push({ id, kind: "unexpected_target" });
  const totals = Object.create(null);
  for (const field of decimalFields) {
    const values = (rows) =>
      rows.flatMap((r) =>
        r[field] === null ? [] : [decimal(r[field]).canonical],
      );
    const x = sumDecimals(values(source)),
      y = sumDecimals(values(target));
    totals[field] = { source: x, target: y, equal: x === y };
  }
  return {
    sourceRows: source.length,
    targetRows: target.length,
    matched: issues.length === 0,
    issues,
    totals,
  };
}
