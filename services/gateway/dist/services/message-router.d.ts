import type pino from 'pino';
import type { InboundEnvelope, Session } from '@entclaw/types';
import type { SessionManager } from './session-manager.js';
import type { AuthService } from './auth.js';
import type { NATSBus } from './nats-bus.js';
import type { AuditService } from './audit.js';
interface RouterDeps {
    session: SessionManager;
    auth: AuthService;
    nats: NATSBus;
    audit: AuditService;
    log: pino.Logger;
}
export declare class MessageRouter {
    private session;
    private auth;
    private nats;
    private audit;
    private log;
    constructor(deps: RouterDeps);
    /**
     * Main entry point for all inbound channel messages.
     * 1. Authenticate & resolve identity
     * 2. Get or create session
     * 3. Enrich envelope with priority, context
     * 4. Publish to agent runtime via NATS
     */
    route(envelope: InboundEnvelope): Promise<Session>;
}
export {};
//# sourceMappingURL=message-router.d.ts.map