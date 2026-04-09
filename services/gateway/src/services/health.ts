/**
 * HealthServer — lightweight HTTP health + readiness probe server
 */
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'http';
import type pino from 'pino';

type HealthCheck = () => boolean | Promise<boolean>;

export class HealthServer {
  private server: Server | null = null;
  private checks = new Map<string, HealthCheck>();
  private readonly port: number;
  private readonly log: pino.Logger;
  private startTime = Date.now();

  constructor({ port, log }: { port: number; log: pino.Logger }) {
    this.port = port;
    this.log = log;
  }

  register(name: string, check: HealthCheck) { this.checks.set(name, check); }

  async start() {
    this.server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      if (req.url === '/health') {
        const results = await Promise.all(
          [...this.checks.entries()].map(async ([name, check]) => [name, await check()] as const)
        );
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
