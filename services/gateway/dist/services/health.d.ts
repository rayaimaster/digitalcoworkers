import type pino from 'pino';
type HealthCheck = () => boolean | Promise<boolean>;
export declare class HealthServer {
    private server;
    private checks;
    private readonly port;
    private readonly log;
    private startTime;
    constructor({ port, log }: {
        port: number;
        log: pino.Logger;
    });
    register(name: string, check: HealthCheck): void;
    start(): Promise<void>;
    stop(): Promise<void>;
}
export {};
//# sourceMappingURL=health.d.ts.map