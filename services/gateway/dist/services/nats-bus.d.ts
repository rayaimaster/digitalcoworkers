import type pino from 'pino';
interface NATSOptions {
    servers: string[];
}
export declare class NATSBus {
    #private;
    private nc;
    private jsm;
    private readonly log;
    private readonly servers;
    private readonly codec;
    constructor(opts: NATSOptions, log: pino.Logger);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    isHealthy(): boolean;
    /** Publish an event to a subject */
    publish(subject: string, data: unknown): Promise<void>;
    /** Subscribe to a subject */
    subscribe<T = unknown>(subject: string, handler: (data: T) => Promise<void>): Promise<any>;
}
export {};
//# sourceMappingURL=nats-bus.d.ts.map