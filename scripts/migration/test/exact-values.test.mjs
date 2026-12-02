import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decimal,
  compareDecimal,
  assertFitsDecimal,
  sumDecimals,
} from "../lib/exact-decimal.mjs";
import { reconcileRows } from "../lib/reconcile-rows.mjs";
test("keeps values beyond safe integer and decimal scale, with no Number coercion", () => {
  assert.equal(
    sumDecimals(["9007199254740993.01", "0.09", "-1"]),
    "9007199254740992.1",
  );
  assert.equal(decimal("-000.000").canonical, "0");
  assert.ok(compareDecimal("028073805.8100", "28073805.81"));
  assert.ok(!compareDecimal("0.7", "700"));
  assert.throws(() => decimal(0.7));
});
test("rejects rounding/overflow instead of adapting data to the target", () => {
  assert.equal(assertFitsDecimal("0.70", 3, 1), "0.7");
  assert.equal(assertFitsDecimal("0.99", 2, 2), "0.99");
  assert.throws(() => assertFitsDecimal("1", 2, 2));
  assert.throws(() => assertFitsDecimal("28.073", 4, 2));
  assert.throws(() => assertFitsDecimal("1000", 3, 0));
  assert.throws(() => assertFitsDecimal("1", 66, 0));
  for (const x of ["1,7", "1e3", "NaN", "Infinity", " 10", "10."])
    assert.throws(() => decimal(x));
});
test("reconciles by ID, preserves null semantics, catches compensating row errors", () => {
  const opts = { key: "id", decimalFields: ["total"], exactFields: ["outlet"] };
  const a = [
    { id: "a", total: "10.10", outlet: "one" },
    { id: "b", total: "20.2", outlet: "two" },
  ];
  assert.ok(
    reconcileRows(
      a,
      [
        { id: "b", total: "20.20", outlet: "two" },
        { id: "a", total: "10.1", outlet: "one" },
      ],
      opts,
    ).matched,
  );
  const r = reconcileRows(
    a,
    [
      { id: "a", total: "11.10", outlet: "one" },
      { id: "b", total: "19.2", outlet: "two" },
    ],
    opts,
  );
  assert.equal(r.matched, false);
  assert.equal(r.issues.length, 2);
  assert.equal(r.totals.total.equal, true);
  assert.throws(() => reconcileRows(a, [a[0], a[0]], opts));
  assert.equal(reconcileRows(a, [a[0]], opts).matched, false);
  assert.equal(
    reconcileRows([{ id: "a", total: null }], [{ id: "a", total: "0" }], {
      key: "id",
      decimalFields: ["total"],
    }).matched,
    false,
  );
  assert.throws(() => reconcileRows(a, [{ ...a[0], total: 10.1 }, a[1]], opts));
});
