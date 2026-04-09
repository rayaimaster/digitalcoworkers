/**
 * NATSBus — wraps NATS JetStream for pub/sub event bus
 */
import { JetStreamManager, NatsConnection, RetentionPolicy, StringCodec, connect } from 'nats';
import type pino from 'pino';

interface NATSOptions {
  servers: string[];
}

const STREAM_NAME = 'ENTCLAW_EVENTS'
const STREAM_SUBJECTS = ['agent.>', 'session.>', 'ticket.>', 'approval.>', 'tool.>', 'auth.>']

export class NATSBus {
  private nc: any = null;
  private jsm: any = null;
  private readonly log: pino.Logger;
  private readonly servers: string[];
  private readonly codec = StringCodec();

  constructor(opts: NATSOptions, log: pino.Logger) {
    this.servers = opts.servers;
    this.log = log;
  }

  async connect() {
    this.nc = await connect({ servers: this.servers, name: 'entclaw-gateway' });
    try {
      this.jsm = await this.nc.jetstreamManager();
      await this.#ensureStream()
    } catch (err) {
      const message = String((err as { code?: string; message?: string })?.code ?? (err as Error)?.message ?? '')
      if (message.includes('503')) {
        throw new Error('NATS is reachable but JetStream is not enabled. Start NATS with `nats-server -js`.')
      }
      // Stream may already exist
    }
  }

  async disconnect() { await this.nc?.drain(); }

  isHealthy() { return this.nc?.isDraining() !== true && this.nc !== null; }

  /** Publish an event to a subject */
  async publish(subject: string, data: unknown) {
    if (!this.nc) throw new Error('NATS not connected');
    const js = this.nc.jetstream();
    await js.publish(subject, this.codec.encode(JSON.stringify(data)));
  }

  /** Subscribe to a subject */
  async subscribe<T = unknown>(subject: string, handler: (data: T) => Promise<void>) {
    if (!this.nc) throw new Error('NATS not connected');
    const sub = this.nc.subscribe(subject);
    (async () => {
      for await (const msg of sub) {
        try {
          const data = JSON.parse(this.codec.decode(msg.data)) as T;
          await handler(data);
        } catch (err) {
          this.log.error({ err, subject }, 'NATS message handler error');
        }
      }
    })();
    return sub;
  }

  async #ensureStream() {
    const config = {
      name: STREAM_NAME,
      subjects: STREAM_SUBJECTS,
      retention: RetentionPolicy.Limits,
      max_bytes: 1_000_000_000,
      max_age: 7 * 24 * 60 * 60 * 1000,
    }

    try {
      await this.jsm.streams.add(config)
      this.log.info('NATS stream ENTCLAW_EVENTS ensured')
      return
    } catch (err) {
      const message = String((err as { code?: string; message?: string })?.code ?? (err as Error)?.message ?? '')
      if (message.includes('503')) {
        throw err
      }
    }

    const info = await this.jsm.streams.info(STREAM_NAME)
    await this.jsm.streams.update(STREAM_NAME, {
      ...info.config,
      subjects: STREAM_SUBJECTS,
      max_age: config.max_age,
      max_bytes: config.max_bytes,
      retention: config.retention,
    })
    this.log.info('NATS stream ENTCLAW_EVENTS updated')
  }
}
