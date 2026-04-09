/**
 * RBAC Enforcement Middleware for Fastify
 *
 * Applied after auth - assumes identity is already on the request.
 */
import type { FastifyRequest, FastifyReply } from "fastify";
import type { RBACPermissions, RoleName } from "@entclaw/types";
interface Identity {
    userId: string;
    tenantId: string;
    email: string;
    role: RoleName;
}
declare module "fastify" {
    interface FastifyRequest {
        identity?: Identity;
    }
}
export declare function requirePermission(permission: keyof RBACPermissions): (req: FastifyRequest, reply: FastifyReply) => Promise<undefined>;
export {};
//# sourceMappingURL=rbac.d.ts.map