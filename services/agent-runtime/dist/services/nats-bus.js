"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NATSBus = void 0;
/**
 * NATSBus — NATS JetStream pub/sub for the agent runtime
 * Compatible with nats v2.x
 */
const nats_1 = require("nats");
const STREAM_NAME = "ENTCLAW_EVENTS";
const STREAM_SUBJECTS = ["agent.>", "session.>", "ticket.>", "approval.>", "tool.>", "auth.>"];
class NATSBus {
    nc = null;
    jsm = null;
    log;
    servers;
    codec = (0, nats_1.StringCodec)();
    constructor(opts, log) {
        this.servers = opts.servers;
        this.log = log;
    }
    async connect() {
        this.nc = await (0, nats_1.connect)({ servers: this.servers, name: "entclaw-agent-runtime" });
        try {
            this.jsm = await this.nc.jetstreamManager();
            await this.#ensureStream();
        }
        catch (err) {
            const message = String(err?.code ?? err?.message ?? "");
            if (message.includes("503")) {
                throw new Error("NATS is reachable but JetStream is not enabled. Start NATS with `nats-server -js`.");
            }
            this.log.debug({ err }, "Stream creation returned (may already exist)");
        }
    }
    async disconnect() { await this.nc?.drain(); }
    isHealthy() { return this.nc !== null && !this.nc.isDraining(); }
    async publish(subject, data) {
        if (!this.nc)
            throw new Error("NATS not connected");
        const js = this.nc.jetstream();
        await js.publish(subject, this.codec.encode(JSON.stringify(data)));
    }
    async subscribe(subject, handler) {
        if (!this.nc)
            throw new Error("NATS not connected");
        const sub = this.nc.subscribe(subject);
        (async () => {
            for await (const msg of sub) {
                try {
                    const data = JSON.parse(this.codec.decode(msg.data));
                    await handler(data);
                }
                catch (err) {
                    this.log.error({ err, subject }, "NATS handler error");
                }
            }
        })();
        return sub;
    }
    async #ensureStream() {
        const config = {
            name: STREAM_NAME,
            subjects: STREAM_SUBJECTS,
            retention: nats_1.RetentionPolicy.Limits,
            max_bytes: 1_000_000_000,
            max_age: 7 * 24 * 60 * 60 * 1000,
        };
        try {
            await this.jsm.streams.add(config);
            this.log.info("NATS stream ENTCLAW_EVENTS ensured");
            return;
        }
        catch (err) {
            const message = String(err?.code ?? err?.message ?? "");
            if (message.includes("503")) {
                throw err;
            }
        }
        const info = await this.jsm.streams.info(STREAM_NAME);
        await this.jsm.streams.update(STREAM_NAME, {
            ...info.config,
            subjects: STREAM_SUBJECTS,
            max_age: config.max_age,
            max_bytes: config.max_bytes,
            retention: config.retention,
        });
        this.log.info("NATS stream ENTCLAW_EVENTS updated");
    }
}
exports.NATSBus = NATSBus;
//# sourceMappingURL=nats-bus.js.map