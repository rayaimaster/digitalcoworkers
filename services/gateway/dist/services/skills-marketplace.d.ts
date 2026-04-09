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
export type SkillTriggerType = "keyword" | "intent" | "schedule" | "event";
export interface SkillTriggerConfig {
    keywords?: string[];
    intentName?: string;
    cronExpr?: string;
    eventSubject?: string;
    [key: string]: unknown;
}
export interface Skill {
    id: string;
    tenantId?: string;
    name: string;
    description: string;
    version: string;
    author: string;
    trigger: SkillTriggerType;
    triggerConfig: SkillTriggerConfig;
    actions: ToolDefinition[];
    requiredPermissions: string[];
    isPublic: boolean;
    createdAt: Date;
    updatedAt?: Date;
}
export declare function validateSkillInput(skill: unknown): skill is Skill;
export declare class SkillsMarketplace {
    /**
     * Register a new skill (upsert by id).
     */
    registerSkill(skill: Skill): Promise<Skill>;
    /**
     * List all skills visible to a tenant (public + tenant-specific).
     */
    listSkills(tenantId: string): Promise<Skill[]>;
    /**
     * Full-text / keyword search across skill name and description.
     */
    findSkills(query: string, tenantId?: string): Promise<Skill[]>;
    /**
     * Get a single skill by id.
     */
    getSkill(id: string): Promise<Skill | null>;
    /**
     * Remove a skill.
     */
    deleteSkill(id: string, tenantId: string): Promise<void>;
    /**
     * Find skills matching a trigger type (for event-driven dispatch).
     */
    findByTrigger(triggerType: SkillTriggerType, tenantId: string): Promise<Skill[]>;
    private rowToSkill;
}
//# sourceMappingURL=skills-marketplace.d.ts.map