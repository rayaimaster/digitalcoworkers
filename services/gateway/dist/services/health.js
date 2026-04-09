"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthServer = void 0;
/**
 * HealthServer — lightweight HTTP health + readiness probe server
 */
const http_1 = require("http");
class HealthServer {
    server = null;
    checks = new Map();
    port;
    log;
    startTime = Date.now();
    constructor({ port, log }) {
        this.port = port;
        this.log = log;
    }
    register(name, check) { this.checks.set(name, check); }
    async start() {
        this.server = (0, http_1.createServer)(async (req, res) => {
            if (req.url === '/health') {
                const results = await Promise.all([...this.checks.entries()].map(async ([name, check]) => [name, await check()]));
                const allOk = results.every(([, ok]) => ok);
                res.writeHead(allOk ? 200 : 503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    status: allOk ? 'healthy' : 'degraded',
                    uptime: Date.now() - this.startTime,
                    checks: Object.fromEntries(results),
                }));
                return;
            }
            res.writeHead(404);
            res.end();
        });
        this.server.listen(this.port);
        this.log.info({ port: this.port }, 'Health server listening');
    }
    async stop() { this.server?.close(); }
}
exports.HealthServer = HealthServer;
//# sourceMappingURL=health.js.map