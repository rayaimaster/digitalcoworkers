"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requirePermission = requirePermission;
const ROLE_PERMISSIONS = {
    platform_admin: { canManageKB: true, canManageSkills: true, canManageAgents: true, canViewAuditLogs: true, canManageTenants: true, canEscalate: true, canViewDashboard: true },
    tenant_admin: { canManageKB: true, canManageSkills: true, canManageAgents: true, canViewAuditLogs: true, canManageTenants: false, canEscalate: true, canViewDashboard: true },
    it_admin: { canManageKB: true, canManageSkills: true, canManageAgents: false, canViewAuditLogs: true, canManageTenants: false, canEscalate: true, canViewDashboard: true },
    it_agent: { canManageKB: false, canManageSkills: false, canManageAgents: false, canViewAuditLogs: false, canManageTenants: false, canEscalate: true, canViewDashboard: true },
    end_user: { canManageKB: false, canManageSkills: false, canManageAgents: false, canViewAuditLogs: false, canManageTenants: false, canEscalate: false, canViewDashboard: false },
};
function requirePermission(permission) {
    return async (req, reply) => {
        const id = req.identity;
        if (!id)
            return reply.status(401).send({ success: false, error: "Unauthenticated" });
        const perms = ROLE_PERMISSIONS[id.role] ?? {};
        if (!perms[permission])
            return reply.status(403).send({ success: false, error: `Forbidden: role '${id.role}' lacks '${permission}'` });
    };
}
//# sourceMappingURL=rbac.js.map