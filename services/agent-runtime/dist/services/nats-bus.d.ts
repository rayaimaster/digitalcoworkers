import type pino from "pino";
export declare class NATSBus {
    #private;
    private nc;
    private jsm;
    private readonly log;
    private readonly servers;
    private readonly codec;
    constructor(opts: {
        servers: string[];
    }, log: pino.Logger);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    isHealthy(): boolean;
    publish(subject: string, data: unknown): Promise<void>;
    subscribe<T = unknown>(subject: string, handler: (data: T) => Promise<void>): Promise<any>;
}
//# sourceMappingURL=nats-bus.d.ts.map