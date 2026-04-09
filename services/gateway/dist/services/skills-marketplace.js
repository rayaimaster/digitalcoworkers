"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SkillsMarketplace = void 0;
exports.validateSkillInput = validateSkillInput;
// ─── DB client (lazy-init via @entclaw/db) ───────────────────
let _prisma = null;
async function getPrisma() {
    if (!_prisma) {
        const { PrismaClient } = await import("@entclaw/db");
        _prisma = new PrismaClient();
    }
    return _prisma;
}
// ─── Validation helpers ──────────────────────────────────────
const REQUIRED_SKILL_FIELDS = ["id", "name", "trigger", "actions"];
function validateSkillInput(skill) {
    if (typeof skill !== "object" || skill === null)
        throw new Error("Skill must be an object");
    const s = skill;
    for (const field of REQUIRED_SKILL_FIELDS) {
        if (s[field] === undefined || s[field] === null) {
            throw new Error(`Skill missing required field: ${field}`);
        }
    }
    if (!["keyword", "intent", "schedule", "event"].includes(String(s.trigger))) {
        throw new Error(`Invalid trigger type: ${s.trigger}`);
    }
    if (!Array.isArray(s.actions)) {
        throw new Error("Skill.actions must be an array");
    }
    return true;
}
// ─── Service class ───────────────────────────────────────────
class SkillsMarketplace {
    /**
     * Register a new skill (upsert by id).
     */
    async registerSkill(skill) {
        validateSkillInput(skill);
        const prisma = await getPrisma();
        const row = await prisma.skill.upsert({
            where: { id: skill.id },
            create: {
                id: skill.id,
                tenant_id: skill.tenantId ?? null,
                name: skill.name,
                description: skill.description,
                version: skill.version,
                author: skill.author,
                trigger: skill.trigger,
                trigger_config: skill.triggerConfig,
                actions: skill.actions,
                required_permissions: skill.requiredPermissions,
                is_public: skill.isPublic,
            },
            update: {
                name: skill.name,
                description: skill.description,
                version: skill.version,
                author: skill.author,
                trigger: skill.trigger,
                trigger_config: skill.triggerConfig,
                actions: skill.actions,
                required_permissions: skill.requiredPermissions,
                is_public: skill.isPublic,
            },
        });
        return this.rowToSkill(row);
    }
    /**
     * List all skills visible to a tenant (public + tenant-specific).
     */
    async listSkills(tenantId) {
        const prisma = await getPrisma();
        const rows = await prisma.skill.findMany({
            where: {
                OR: [
                    { is_public: true },
                    { tenant_id: tenantId },
                ],
            },
            orderBy: { created_at: "desc" },
        });
        return rows.map(this.rowToSkill);
    }
    /**
     * Full-text / keyword search across skill name and description.
     */
    async findSkills(query, tenantId) {
        const prisma = await getPrisma();
        const rows = await prisma.skill.findMany({
            where: {
                AND: [
                    {
                        OR: [
                            { name: { contains: query, mode: "insensitive" } },
                            { description: { contains: query, mode: "insensitive" } },
                        ],
                    },
                    tenantId
                        ? { OR: [{ is_public: true }, { tenant_id: tenantId }] }
                        : { is_public: true },
                ],
            },
            orderBy: { created_at: "desc" },
        });
        return rows.map(this.rowToSkill);
    }
    /**
     * Get a single skill by id.
     */
    async getSkill(id) {
        const prisma = await getPrisma();
        const row = await prisma.skill.findUnique({ where: { id } });
        return row ? this.rowToSkill(row) : null;
    }
    /**
     * Remove a skill.
     */
    async deleteSkill(id, tenantId) {
        const prisma = await getPrisma();
        await prisma.skill.deleteMany({ where: { id, tenant_id: tenantId } });
    }
    /**
     * Find skills matching a trigger type (for event-driven dispatch).
     */
    async findByTrigger(triggerType, tenantId) {
        const prisma = await getPrisma();
        const rows = await prisma.skill.findMany({
            where: {
                trigger: triggerType,
                OR: [{ is_public: true }, { tenant_id: tenantId }],
            },
        });
        return rows.map(this.rowToSkill);
    }
    // ─── Row → Domain mapper ─────────────────────────────────
    rowToSkill(row) {
        return {
            id: row.id,
            tenantId: row.tenant_id ?? undefined,
            name: row.name,
            description: row.description,
            version: row.version,
            author: row.author,
            trigger: row.trigger,
            triggerConfig: row.trigger_config,
            actions: row.actions,
            requiredPermissions: row.required_permissions,
            isPublic: row.is_public,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
        };
    }
}
exports.SkillsMarketplace = SkillsMarketplace;
//# sourceMappingURL=skills-marketplace.js.map