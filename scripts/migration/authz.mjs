// Pure migration-stage authorization model. Never used by live Matoer routes.
// Server must load status and assignments from DB on every protected request.
const GLOBAL_POS_ROLES = new Set(["owner", "finance", "hrd", "admin_pusat", "admin_gudang"]);

export function canReadOutlet({ user, assignments, outletId, outletAreaId = null }) {
  if (!user || user.status !== "aktif" || !outletId || !Array.isArray(assignments)) return false;
  return assignments.some((assignment) => {
    if (assignment.userId !== user.id) return false;
    if (assignment.scopeType === "outlet") return assignment.outletId === outletId && assignment.areaId == null;
    if (assignment.scopeType === "area") return assignment.role === "manajer_area" && outletAreaId != null && assignment.areaId === outletAreaId && assignment.outletId == null;
    return assignment.scopeType === "global" && assignment.outletId == null && assignment.areaId == null && GLOBAL_POS_ROLES.has(assignment.role);
  });
}

export function canUseSession({ user, session, now }) {
  if (!user || user.status !== "aktif" || !session || session.userId !== user.id) return false;
  if (session.revokedAt != null) return false;
  const current = Date.parse(now);
  const created = Date.parse(session.createdAt);
  const expires = Date.parse(session.expiresAt);
  return Number.isFinite(current) && Number.isFinite(created) && Number.isFinite(expires) && created <= current && current < expires;
}

export function canAccessOutlet({ user, session, assignments, outletId, outletAreaId = null, now }) {
  return canUseSession({ user, session, now }) && canReadOutlet({ user, assignments, outletId, outletAreaId });
}
