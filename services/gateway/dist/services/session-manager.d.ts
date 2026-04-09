import type pino from 'pino';
import type { Session, SessionState, Message, InboundEnvelope } from '@entclaw/types';
import { AuditService } from './audit.js';
interface SessionManagerDeps {
    redisUrl: string;
    log: pino.Logger;
    audit: AuditService;
}
export declare class SessionManager {
    #private;
    private redis;
    private log;
    private audit;
    constructor({ redisUrl, log, audit }: SessionManagerDeps);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    isHealthy(): boolean;
    private key;
    private threadAliasKey;
    private continuityAliasKey;
    getOrCreate(envelope: InboundEnvelope): Promise<Session>;
    get(tenantId: string, threadId: string): Promise<Session | null>;
    getById(sessionId: string): Promise<Session | null>;
    updateState(sessionId: string, state: SessionState, extra?: Partial<Session>): Promise<void>;
    appendMessage(sessionId: string, message: Message): Promise<void>;
    setAgentType(sessionId: string, agentType: string): Promise<void>;
    resolve(sessionId: string): Promise<void>;
    listActive(tenantId: string, limit?: number): Promise<Session[]>;
}
export {};
//# sourceMappingURL=session-manager.d.ts.map