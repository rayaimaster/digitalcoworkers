"use strict";
// ============================================================
// EntClaw — Shared TypeScript Types
// ============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROLE_PERMISSION_MATRIX = void 0;
exports.permissionsForRole = permissionsForRole;
exports.ROLE_PERMISSION_MATRIX = {
    platform_admin: {
        canManageKB: true,
        canManageSkills: true,
        canManageAgents: true,
        canManageModels: true,
        canManageConfig: true,
        canManageUsers: true,
        canManageConnectors: true,
        canManageIntegrations: true,
        canManageMcpServers: true,
        canApproveActions: true,
        canViewAuditLogs: true,
        canManageTenants: true,
        canEscalate: true,
        canViewDashboard: true,
    },
    tenant_admin: {
        canManageKB: true,
        canManageSkills: true,
        canManageAgents: true,
        canManageModels: true,
        canManageConfig: true,
        canManageUsers: true,
        canManageConnectors: true,
        canManageIntegrations: true,
        canManageMcpServers: true,
        canApproveActions: true,
        canViewAuditLogs: true,
        canManageTenants: false,
        canEscalate: true,
        canViewDashboard: true,
    },
    it_admin: {
        canManageKB: true,
        canManageSkills: true,
        canManageAgents: false,
        canManageModels: true,
        canManageConfig: false,
        canManageUsers: false,
        canManageConnectors: false,
        canManageIntegrations: false,
        canManageMcpServers: false,
        canApproveActions: true,
        canViewAuditLogs: true,
        canManageTenants: false,
        canEscalate: true,
        canViewDashboard: true,
    },
    it_agent: {
        canManageKB: false,
        canManageSkills: false,
        canManageAgents: false,
        canManageModels: false,
        canManageConfig: false,
        canManageUsers: false,
        canManageConnectors: false,
        canManageIntegrations: false,
        canManageMcpServers: false,
        canApproveActions: false,
        canViewAuditLogs: false,
        canManageTenants: false,
        canEscalate: true,
        canViewDashboard: true,
    },
    end_user: {
        canManageKB: false,
        canManageSkills: false,
        canManageAgents: false,
        canManageModels: false,
        canManageConfig: false,
        canManageUsers: false,
        canManageConnectors: false,
        canManageIntegrations: false,
        canManageMcpServers: false,
        canApproveActions: false,
        canViewAuditLogs: false,
        canManageTenants: false,
        canEscalate: false,
        canViewDashboard: false,
    },
};
function permissionsForRole(role) {
    return exports.ROLE_PERMISSION_MATRIX[role];
}
//# sourceMappingURL=index.js.map