/**
 * Skills Marketplace Service
 *
 * Registry for IT team–published skills (tools, triggers, actions).
 * Skills are stored in PostgreSQL via the Skill model and indexed by
 * tenant, trigger type, and keywords.
 *
 * A Skill aggregates:
 *  - metadata (id, name, version, author)
 *  - trigger  (keyword / intent / schedule / event)
 *  - actions  (ToolDefinition[] — the actual capabilities)
 *  - RBAC     (requiredPermissions)
 */
import type { ToolDefinition } from "@entclaw/types";

// ─── Interfaces ──────────────────────────────────────────────

export type SkillTriggerType = "keyword" | "intent" | "schedule" | "event";

export interface SkillTriggerConfig {
  keywords?:    string[];
  intentName?:  string;
  cronExpr?:    string;
  eventSubject?: string;
  [key: string]: unknown;
}

export interface Skill {
  id:                  string;
  tenantId?:           string;
  name:                string;
  description:         string;
  version:             string;
  author:              string;
  trigger:             SkillTriggerType;
  triggerConfig:       SkillTriggerConfig;
  actions:             ToolDefinition[];
  requiredPermissions: string[];
  isPublic:            boolean;
  createdAt:           Date;
  updatedAt?:          Date;
}

interface SkillRow {
  id:                  string;
  tenant_id:           string | null;
  name:                string;
  description:         string;
  version:             string;
  author:              string;
  trigger:             string;
  trigger_config:      SkillTriggerConfig;
  actions:             ToolDefinition[];
  required_permissions: string[];
  is_public:           boolean;
  created_at:          Date;
  updated_at:           Date;
}

// ─── DB client (lazy-init via @entclaw/db) ───────────────────

let _prisma: import("@prisma/client").PrismaClient | null = null;

async function getPrisma(): Promise<import("@prisma/client").PrismaClient> {
  if (!_prisma) {
    const { PrismaClient, loadWorkspaceEnv } = await import("@entclaw/db");
    loadWorkspaceEnv();
    _prisma = new PrismaClient();
  }
  return _prisma;
}

// ─── Validation helpers ──────────────────────────────────────

const REQUIRED_SKILL_FIELDS: Array<keyof Skill> = ["id", "name", "trigger", "actions"];

export function validateSkillInput(skill: unknown): skill is Skill {
  if (typeof skill !== "object" || skill === null) throw new Error("Skill must be an object");
  const s = skill as Record<string, unknown>;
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

export class SkillsMarketplace {
  /**
   * Register a new skill (upsert by id).
   */
  async registerSkill(skill: Skill): Promise<Skill> {
    validateSkillInput(skill);

    const prisma = await getPrisma();
    const row = await prisma.skill.upsert({
      where:  { id: skill.id },
      create: {
        id:                   skill.id,
        tenant_id:            skill.tenantId ?? null,
        name:                 skill.name,
        description:          skill.description,
        version:              skill.version,
        author:               skill.author,
        trigger:              skill.trigger,
        trigger_config:       skill.triggerConfig,
        actions:              skill.actions,
        required_permissions: skill.requiredPermissions,
        is_public:            skill.isPublic,
      },
      update: {
        name:                 skill.name,
        description:          skill.description,
        version:              skill.version,
        author:               skill.author,
        trigger:              skill.trigger,
        trigger_config:       skill.triggerConfig,
        actions:              skill.actions,
        required_permissions: skill.requiredPermissions,
        is_public:            skill.isPublic,
      },
    });

    return this.rowToSkill(row);
  }

  /**
   * List all skills visible to a tenant (public + tenant-specific).
   */
  async listSkills(tenantId: string): Promise<Skill[]> {
    const prisma = await getPrisma();
    const rows   = await prisma.skill.findMany({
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
  async findSkills(query: string, tenantId?: string): Promise<Skill[]> {
    const prisma = await getPrisma();
    const rows   = await prisma.skill.findMany({
      where: {
        AND: [
          {
            OR: [
              { name:        { contains: query, mode: "insensitive" } },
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
  async getSkill(id: string): Promise<Skill | null> {
    const prisma = await getPrisma();
    const row    = await prisma.skill.findUnique({ where: { id } });
    return row ? this.rowToSkill(row) : null;
  }

  /**
   * Remove a skill.
   */
  async deleteSkill(id: string, tenantId: string): Promise<void> {
    const prisma = await getPrisma();
    await prisma.skill.deleteMany({ where: { id, tenant_id: tenantId } });
  }

  /**
   * Find skills matching a trigger type (for event-driven dispatch).
   */
  async findByTrigger(
    triggerType: SkillTriggerType,
    tenantId:    string,
  ): Promise<Skill[]> {
    const prisma = await getPrisma();
    const rows   = await prisma.skill.findMany({
      where: {
        trigger:  triggerType,
        OR: [{ is_public: true }, { tenant_id: tenantId }],
      },
    });
    return rows.map(this.rowToSkill);
  }

  // ─── Row → Domain mapper ─────────────────────────────────

  private rowToSkill(row: SkillRow): Skill {
    return {
      id:                   row.id,
      tenantId:             row.tenant_id ?? undefined,
      name:                 row.name,
      description:          row.description,
      version:              row.version,
      author:               row.author,
      trigger:              row.trigger as SkillTriggerType,
      triggerConfig:        row.trigger_config,
      actions:              row.actions,
      requiredPermissions: row.required_permissions,
      isPublic:             row.is_public,
      createdAt:           row.created_at,
      updatedAt:           row.updated_at,
    };
  }
}
