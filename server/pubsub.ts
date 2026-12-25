import { EventEmitter } from 'events';
import { createClient } from 'redis';

export type PubSubHandler = (channel: string, payload: string) => void;

/**
 * Optional Redis Pub/Sub event bus for horizontal WebSocket scaling (G1).
 * When REDIS_URL is configured, broadcasts propagate across all backend instances.
 * Otherwise, uses an in-process EventEmitter for single-instance deployment.
 */
class PubSubBus {
  private emitter = new EventEmitter();
  private publisher: any = null;
  private subscriber: any = null;
  private mode: 'redis' | 'memory' = 'memory';
  private lastError: string | null = null;
  private initialized = false;
  private handlers = new Map<string, Set<PubSubHandler>>();

  private validateRedisUrl(rawUrl: string): { url: string | null; reason: string | null } {
    const cleaned = rawUrl.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (/^redis-cli\b/i.test(cleaned)) {
      return {
        url: null,
        reason:
          'REDIS_URL contains a redis-cli command instead of a URL. Save only the connection URL (use rediss://... when --tls is enabled).',
      };
    }
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
        return { url: null, reason: 'REDIS_URL must start with redis:// or rediss://.' };
      }
      return { url: cleaned, reason: null };
    } catch {
      return { url: null, reason: 'REDIS_URL is not a valid redis:// or rediss:// URL.' };
    }
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    const rawUrl = process.env.REDIS_URL?.trim();
    if (!rawUrl) {
      this.mode = 'memory';
      this.lastError = null;
      return;
    }
    const { url, reason } = this.validateRedisUrl(rawUrl);
    if (!url) {
      this.lastError = reason;
      this.mode = 'memory';
      console.warn('[PubSub] Skipping Redis connection and using in-memory bus:', reason);
      return;
    }
    try {
      const pub = createClient({ url, socket: { connectTimeout: 5000 } });
      const sub = createClient({ url, socket: { connectTimeout: 5000 } });
      pub.on('error', (err) => {
        const msg = String(err?.message ?? err).replace(/\/\/[^@]+@/, '//***@');
        this.lastError = msg.slice(0, 220);
        console.error('[Redis Pub] Error:', this.lastError);
      });
      sub.on('error', (err) => {
        const msg = String(err?.message ?? err).replace(/\/\/[^@]+@/, '//***@');
        this.lastError = msg.slice(0, 220);
        console.error('[Redis Sub] Error:', this.lastError);
      });
      await Promise.all([pub.connect(), sub.connect()]);
      this.publisher = pub;
      this.subscriber = sub;
      this.mode = 'redis';
      this.lastError = null;
      console.log('[PubSub] Connected to Redis for multi-instance WebSocket scaling');
    } catch (err: any) {
      const msg = String(err?.message ?? err).replace(/\/\/[^@]+@/, '//***@');
      this.lastError = msg.slice(0, 220);
      console.warn('[PubSub] Redis unavailable, falling back to in-memory bus:', this.lastError);
      this.mode = 'memory';
    }
  }

  getStatus() {
    return {
      mode: this.mode,
      label: this.mode === 'redis' ? 'Redis Pub/Sub' : 'In-Process Event Bus',
      configuredUrl: Boolean(process.env.REDIS_URL?.trim()),
      lastError: this.lastError,
    };
  }

  async subscribe(channel: string, handler: PubSubHandler): Promise<void> {
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
      if (this.mode === 'redis' && this.subscriber) {
        await this.subscriber.subscribe(channel, (message: string) => {
          const listeners = this.handlers.get(channel);
          listeners?.forEach((fn) => fn(channel, message));
        });
      } else {
        this.emitter.on(channel, (message: string) => {
          const listeners = this.handlers.get(channel);
          listeners?.forEach((fn) => fn(channel, message));
        });
      }
    }
    set.add(handler);
  }

  async publish(channel: string, payload: unknown): Promise<void> {
    const encoded = typeof payload === 'string' ? payload : JSON.stringify(payload);
    if (this.mode === 'redis' && this.publisher) {
      try {
        await this.publisher.publish(channel, encoded);
        return;
      } catch (err: any) {
        console.warn('[PubSub] Redis publish failed, emitting locally:', err?.message ?? err);
      }
    }
    this.emitter.emit(channel, encoded);
  }
}

export const pubsub = new PubSubBus();
