"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerSkillRoutes = registerSkillRoutes;
const crypto_1 = __importDefault(require("crypto"));
async function requireSkillAdmin(auth, req, reply) {
    const query = (req.query ?? {});
    const tenantId = String(query.tenantId ?? 'default');
    const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId });
    if (!identity) {
        reply.status(401).send({ success: false, error: 'Unauthenticated' });
        return null;
    }
    if (!await auth.checkAccess(identity, 'manage_skills')) {
        reply.status(403).send({ success: false, error: 'Forbidden' });
        return null;
    }
    return { identity, tenantId };
}
async function registerSkillRoutes(deps) {
    const { fastify, auth, audit, db } = deps;
    fastify.get('/api/v1/admin/skills', async (req, reply) => {
        const access = await requireSkillAdmin(auth, req, reply);
        if (!access)
            return;
        const items = await db.skills.listVisible(access.tenantId);
        return reply.send({ success: true, data: items });
    });
    fastify.post('/api/v1/admin/skills', async (req, reply) => {
        const access = await requireSkillAdmin(auth, req, reply);
        if (!access)
            return;
        const body = (req.body ?? {});
        const skill = await db.skills.upsert({
            id: body.id ?? crypto_1.default.randomUUID(),
            tenantId: access.tenantId,
            name: String(body.name ?? 'Untitled Skill'),
            description: String(body.description ?? ''),
            systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : '',
            additionalInstructions: typeof body.additionalInstructions === 'string' ? body.additionalInstructions : '',
            allowedTools: Array.isArray(body.allowedTools) ? body.allowedTools.map(String) : [],
            enabled: typeof body.enabled === 'boolean' ? body.enabled : true,
            isPublic: Boolean(body.isPublic),
            triggerType: body.triggerType ?? 'event',
            triggerConfig: body.triggerConfig ?? {},
            updatedBy: access.identity.email,
        });
        audit.log({
            eventType: body.id ? 'skill.updated' : 'skill.created',
            actor: 'admin',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            eventData: { skillId: skill?.id, updatedBy: access.identity.email },
        });
        return reply.send({ success: true, data: skill });
    });
    fastify.delete('/api/v1/admin/skills/:id', async (req, reply) => {
        const access = await requireSkillAdmin(auth, req, reply);
        if (!access)
            return;
        await db.skills.delete(req.params.id, access.tenantId);
        audit.log({
            eventType: 'skill.deleted',
            actor: 'admin',
            tenantId: access.tenantId,
            userId: access.identity.userId,
            eventData: { skillId: req.params.id },
        });
        return reply.send({ success: true });
    });
}
//# sourceMappingURL=skills.js.map