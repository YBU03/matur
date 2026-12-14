import test from "node:test";
import assert from "node:assert/strict";
import { canReadOutlet, canUseSession, canAccessOutlet } from "../authz.mjs";

const user = { id: "u1", status: "aktif" };
const outlet = { userId: "u1", role: "mitra", scopeType: "outlet", outletId: "o1", areaId: null };

test("outlet grants are exact, account status and ownership are checked", () => {
  assert.equal(canReadOutlet({ user, assignments: [outlet], outletId: "o1" }), true);
  assert.equal(canReadOutlet({ user, assignments: [outlet], outletId: "o2" }), false);
  assert.equal(canReadOutlet({ user: { ...user, status: "nonaktif" }, assignments: [outlet], outletId: "o1" }), false);
  assert.equal(canReadOutlet({ user, assignments: [{ ...outlet, userId: "other" }], outletId: "o1" }), false);
});

test("global scope is limited to reviewed roles; unknown and area roles fail closed", () => {
  for (const role of ["owner", "finance", "hrd", "admin_pusat", "admin_gudang"]) {
    assert.equal(canReadOutlet({ user, assignments: [{ userId: user.id, role, scopeType: "global", outletId: null, areaId: null }], outletId: "o2" }), true);
  }
  for (const role of ["mitra", "kasir", "barista", "marketing", "pemantau_pos", "manajer_area", "unexpected"]) {
    assert.equal(canReadOutlet({ user, assignments: [{ userId: user.id, role, scopeType: "global", outletId: null, areaId: null }], outletId: "o2" }), false);
  }
  assert.equal(canReadOutlet({ user, assignments: null, outletId: "o1" }), false);
});

test("area manager sees only outlets in the assigned area", () => {
  const assignments = [{ userId: "u1", role: "manajer_area", scopeType: "area", outletId: null, areaId: "a1" }];
  assert.equal(canReadOutlet({ user, assignments, outletId: "o1", outletAreaId: "a1" }), true);
  assert.equal(canReadOutlet({ user, assignments, outletId: "o2", outletAreaId: "a2" }), false);
  assert.equal(canReadOutlet({ user, assignments, outletId: "o2" }), false);
});

test("revoked, expired, foreign-user and disabled sessions cannot be used", () => {
  const now = "2026-12-14T04:00:00Z";
  const session = { userId: "u1", createdAt: "2026-12-14T03:00:00Z", expiresAt: "2026-12-14T05:00:00Z", revokedAt: null };
  assert.equal(canUseSession({ user, session, now }), true);
  assert.equal(canUseSession({ user, session: { ...session, revokedAt: now }, now }), false);
  assert.equal(canUseSession({ user, session, now: session.expiresAt }), false);
  assert.equal(canUseSession({ user, session: { ...session, userId: "other" }, now }), false);
  assert.equal(canUseSession({ user: { ...user, status: "nonaktif" }, session, now }), false);
  assert.equal(canUseSession({ user, session, now: "invalid" }), false);
});

test("combined gate cannot read outlet with a revoked session despite a valid role", () => {
  const now = "2026-12-14T04:00:00Z";
  const session = { userId: "u1", createdAt: "2026-12-14T03:00:00Z", expiresAt: "2026-12-14T05:00:00Z", revokedAt: null };
  assert.equal(canAccessOutlet({ user, session, assignments: [outlet], outletId: "o1", now }), true);
  assert.equal(canAccessOutlet({ user, session: { ...session, revokedAt: now }, assignments: [outlet], outletId: "o1", now }), false);
  assert.equal(canAccessOutlet({ user, session, assignments: [outlet], outletId: "o2", now }), false);
});
