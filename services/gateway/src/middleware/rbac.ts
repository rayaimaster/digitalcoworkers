/**
 * RBAC Enforcement Middleware for Fastify
 *
 * Applied after auth - assumes identity is already on the request.
 */
import type { FastifyRequest, FastifyReply } from "fastify";
import type { RBACPermissions, RoleName } from "@entclaw/types";

const ROLE_PERMISSIONS: Record<RoleName, RBACPermissions> = {
  platform_admin: { canManageKB:true, canManageSkills:true, canManageAgents:true, canManageModels:true, canManageConfig:true, canManageUsers:true, canManageConnectors:true, canApproveActions:true, canViewAuditLogs:true, canManageTenants:true, canEscalate:true, canViewDashboard:true },
  tenant_admin:   { canManageKB:true, canManageSkills:true, canManageAgents:true, canManageModels:true, canManageConfig:true, canManageUsers:true, canManageConnectors:true, canApproveActions:true, canViewAuditLogs:true, canManageTenants:false, canEscalate:true, canViewDashboard:true },
  it_admin:       { canManageKB:true, canManageSkills:true, canManageAgents:false, canManageModels:true, canManageConfig:false, canManageUsers:false, canManageConnectors:false, canApproveActions:true, canViewAuditLogs:true, canManageTenants:false, canEscalate:true, canViewDashboard:true },
  it_agent:       { canManageKB:false, canManageSkills:false, canManageAgents:false, canManageModels:false, canManageConfig:false, canManageUsers:false, canManageConnectors:false, canApproveActions:false, canViewAuditLogs:false, canManageTenants:false, canEscalate:true, canViewDashboard:true },
  end_user:       { canManageKB:false, canManageSkills:false, canManageAgents:false, canManageModels:false, canManageConfig:false, canManageUsers:false, canManageConnectors:false, canApproveActions:false, canViewAuditLogs:false, canManageTenants:false, canEscalate:false, canViewDashboard:false },
};

interface Identity { userId: string; tenantId: string; email: string; role: RoleName; }

declare module "fastify" {
  interface FastifyRequest { identity?: Identity; }
}

export function requirePermission(permission: keyof RBACPermissions) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const id = req.identity;
    if (!id) return reply.status(401).send({ success: false, error: "Unauthenticated" });
    const perms = ROLE_PERMISSIONS[id.role] ?? {};
    if (!perms[permission]) return reply.status(403).send({ success: false, error: `Forbidden: role '${id.role}' lacks '${permission}'` });
  };
}
