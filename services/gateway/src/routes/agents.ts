import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AgentType } from '@entclaw/types';
import type { AgentConfigStore } from '../services/agent-config-store.js';
import type { AuthService } from '../services/auth.js';
import type { AuditService } from '../services/audit.js';

function parseAgentType(value: string): AgentType | null {
  return value === 'triage' || value === 'resolver' || value === 'escalation'
    ? value
    : null;
}

async function resolveAgentAdmin(
  auth: AuthService,
  req: FastifyRequest,
  reply: FastifyReply,
  action: 'manage_agents' | 'view_dashboard'
) {
  const query = (req.query ?? {}) as Record<string, string>;
  const tenantId = String(query.tenantId ?? 'default');
  const identity = await auth.getIdentityFromAuthorization(req.headers.authorization, { tenantId });

  if (!identity) {
    reply.status(401).send({ success: false, error: 'Unauthenticated' });
    return null;
  }

  const allowed = await auth.checkAccess(identity, action);
  if (!allowed) {
    reply.status(403).send({ success: false, error: 'Forbidden' });
    return null;
  }

  return { identity, tenantId };
}

export async function registerAgentAdminRoutes(deps: {
  fastify: FastifyInstance;
  auth: AuthService;
  audit: AuditService;
  store: AgentConfigStore;
}) {
  const { fastify, auth, audit, store } = deps;

  fastify.get('/api/v1/admin/agents/tools', async (req, reply) => {
    const access = await resolveAgentAdmin(auth, req, reply, 'view_dashboard');
    if (!access) return;
    return reply.send({ success: true, data: await store.listToolCatalog(access.tenantId) });
  });

  fastify.get('/api/v1/admin/agents', async (req, reply) => {
    const access = await resolveAgentAdmin(auth, req, reply, 'view_dashboard');
    if (!access) return;
    const configs = await store.getAll(access.tenantId);
    return reply.send({ success: true, data: configs });
  });

  fastify.get<{ Params: { agentType: string } }>('/api/v1/admin/agents/:agentType', async (req, reply) => {
    const access = await resolveAgentAdmin(auth, req, reply, 'view_dashboard');
    if (!access) return;

    const agentType = parseAgentType(req.params.agentType);
    if (!agentType) {
      return reply.status(404).send({ success: false, error: 'Unknown agent type' });
    }

    const config = await store.get(access.tenantId, agentType);
    return reply.send({ success: true, data: config });
  });

  fastify.put<{ Params: { agentType: string } }>('/api/v1/admin/agents/:agentType', async (req, reply) => {
    const access = await resolveAgentAdmin(auth, req, reply, 'manage_agents');
    if (!access) return;

    const agentType = parseAgentType(req.params.agentType);
    if (!agentType) {
      return reply.status(404).send({ success: false, error: 'Unknown agent type' });
    }

    const updated = await store.update(
      access.tenantId,
      agentType,
      (req.body ?? {}) as Record<string, unknown>,
      access.identity.email
    );

    audit.log({
      eventType: 'agent.config.updated',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      actor: 'admin',
      eventData: { agentType, updatedBy: access.identity.email },
    });

    return reply.send({ success: true, data: updated });
  });

  fastify.post<{ Params: { agentType: string } }>('/api/v1/admin/agents/:agentType/reset', async (req, reply) => {
    const access = await resolveAgentAdmin(auth, req, reply, 'manage_agents');
    if (!access) return;

    const agentType = parseAgentType(req.params.agentType);
    if (!agentType) {
      return reply.status(404).send({ success: false, error: 'Unknown agent type' });
    }

    const reset = await store.reset(access.tenantId, agentType, access.identity.email);
    audit.log({
      eventType: 'agent.config.reset',
      tenantId: access.tenantId,
      userId: access.identity.userId,
      actor: 'admin',
      eventData: { agentType, updatedBy: access.identity.email },
    });

    return reply.send({ success: true, data: reset });
  });
}
