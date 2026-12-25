import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { storage } from './storage.ts';
import { pubsub } from './pubsub.ts';
import { buildScoreboardSnapshot } from './scoring.ts';
import type {
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  PollSummary,
  ScoreboardSnapshot,
} from './types.ts';

interface ManagedSocket extends WebSocket {
  isAlive?: boolean;
  matchId?: string;
  replaying?: boolean;
  pendingBuffer?: Array<{ type: string; seq?: number; raw: string }>;
}

const CHANNEL_PREFIX = 'krikbuzz:match:';

export class WebSocketHub {
  private wss: WebSocketServer | null = null;
  private matchClients = new Map<string, Set<ManagedSocket>>();
  private subscribedChannels = new Set<string>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  attach(server: HttpServer, path = '/ws'): WebSocketServer {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (req, socket, head) => {
      try {
        const url = new URL(req.url || '/', 'http://localhost');
        if (url.pathname !== path) {
          // Leave other upgrade routes (if any) untouched
          return;
        }
        const origin = req.headers.origin;
        if (origin) {
          let allowed = false;
          try {
            const parsedOrigin = new URL(origin);
            const originHost = parsedOrigin.hostname;
            const reqHost = (req.headers.host || '').split(':')[0];
            if (
              originHost === reqHost ||
              originHost === 'localhost' ||
              originHost === '127.0.0.1' ||
              originHost.endsWith('.run.app') ||
              (process.env.APP_URL && origin === new URL(process.env.APP_URL).origin)
            ) {
              allowed = true;
            }
          } catch {
            allowed = false;
          }
          if (!allowed) {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
          }
        }
        this.wss!.handleUpgrade(req, socket, head, (ws) => {
          this.wss!.emit('connection', ws, req);
        });
      } catch {
        socket.destroy();
      }
    });

    this.wss.on('connection', (rawWs, req) => {
      const ws = rawWs as ManagedSocket;
      ws.isAlive = true;
      ws.on('pong', () => {
        ws.isAlive = true;
      });
      void this.handleConnection(ws, req.url || '/ws');
    });

    this.heartbeatTimer = setInterval(() => {
      this.matchClients.forEach((clients) => {
        clients.forEach((ws) => {
          if (!ws.isAlive) {
            ws.terminate();
            clients.delete(ws);
            return;
          }
          ws.isAlive = false;
          ws.ping();
        });
      });
    }, 25000);
    this.heartbeatTimer.unref?.();

    return this.wss;
  }

  private async ensureSubscribed(matchId: string) {
    if (this.subscribedChannels.has(matchId)) return;
    this.subscribedChannels.add(matchId);
    await pubsub.subscribe(`${CHANNEL_PREFIX}${matchId}`, (_channel, message) => {
      this.deliverLocal(matchId, message);
    });
  }

  private async handleConnection(ws: ManagedSocket, rawUrl: string) {
    const url = new URL(rawUrl, 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || 'demo').trim() || 'demo';
    const sinceParam = url.searchParams.get('since');
    const sinceSeq = sinceParam !== null ? Math.max(0, Number.parseInt(sinceParam, 10) || 0) : 0;

    ws.matchId = matchId;
    ws.replaying = true;
    ws.pendingBuffer = [];

    let clients = this.matchClients.get(matchId);
    if (!clients) {
      clients = new Set();
      this.matchClients.set(matchId, clients);
    }
    clients.add(ws);

    ws.on('close', () => {
      const set = this.matchClients.get(matchId);
      set?.delete(ws);
      void this.publishPresence(matchId);
    });
    ws.on('error', () => {
      const set = this.matchClients.get(matchId);
      set?.delete(ws);
    });

    ws.on('message', (data) => {
      // Allow client ping JSON messages for application-level keepalive
      try {
        const parsed = JSON.parse(data.toString());
        if (parsed?.type === 'ping' && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed client frames safely
      }
    });

    await this.ensureSubscribed(matchId);

    try {
      const match = await storage.getMatch(matchId);
      if (!match) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'error', message: `Match "${matchId}" not found` }));
          ws.close();
        }
        return;
      }

      // Replay missed balls strictly after sinceSeq BEFORE draining buffered live events.
      // When a client connects cold (since=0), cap the initial replay to the latest 200 balls
      // to protect bandwidth and startup latency while preserving exact gap-free replay for since > 0.
      const missedBalls = await storage.getBallsSince(matchId, sinceSeq, sinceSeq === 0 ? 200 : undefined);
      const roundBalls = await storage.getBallsForRound(matchId, match.currentRound);
      const scoreboard = buildScoreboardSnapshot(match, roundBalls);

      let lastSentSeq = sinceSeq;

      // Send replay header & current snapshot first
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'sync',
            matchId,
            since: sinceSeq,
            replayCount: missedBalls.length,
            connectedClients: this.getClientCount(matchId),
            scoreboard,
          })
        );
      }

      // Replay every missed ball in exact ascending seq order
      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq <= lastSentSeq) continue;
        ws.send(
          JSON.stringify({
            type: 'ball',
            seq: ball.seq,
            matchId,
            replay: true,
            ball,
          })
        );
        lastSentSeq = ball.seq;
      }

      // Drain any live events emitted during the async replay window without duplicates or gaps
      const buffer = ws.pendingBuffer ?? [];
      ws.pendingBuffer = [];
      ws.replaying = false;

      buffer.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
      for (const item of buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (item.type === 'ball' && typeof item.seq === 'number') {
          if (item.seq <= lastSentSeq) continue;
          lastSentSeq = item.seq;
        }
        ws.send(item.raw);
      }

      void this.publishPresence(matchId);
    } catch (err) {
      console.error('[WS] Failed during replay sync:', err);
      ws.replaying = false;
      ws.pendingBuffer = [];
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'error', message: 'Temporary sync error, please retry.' }));
      }
    }
  }

  private deliverLocal(matchId: string, raw: string) {
    const clients = this.matchClients.get(matchId);
    if (!clients || clients.size === 0) return;

    let parsedType = 'event';
    let parsedSeq: number | undefined;
    try {
      const parsed = JSON.parse(raw);
      parsedType = parsed?.type || 'event';
      if (typeof parsed?.seq === 'number') parsedSeq = parsed.seq;
    } catch {
      // Keep defaults
    }

    clients.forEach((ws) => {
      if (ws.readyState !== WebSocket.OPEN) {
        clients.delete(ws);
        return;
      }
      if (ws.replaying) {
        ws.pendingBuffer?.push({ type: parsedType, seq: parsedSeq, raw });
        return;
      }
      ws.send(raw);
    });
  }

  getClientCount(matchId: string): number {
    const set = this.matchClients.get(matchId);
    if (!set) return 0;
    let open = 0;
    set.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN) open += 1;
    });
    return open;
  }

  getTotalClientCount(): number {
    let total = 0;
    this.matchClients.forEach((_set, matchId) => {
      total += this.getClientCount(matchId);
    });
    return total;
  }

  async publishBall(matchId: string, ball: BallRecord, scoreboard: ScoreboardSnapshot) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'ball',
      seq: ball.seq,
      matchId,
      replay: false,
      ball,
      scoreboard,
    });
  }

  async publishCommentaryUpdate(matchId: string, seq: number, commentary: string, aiGenerated: boolean) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'commentary_update',
      matchId,
      seq,
      commentary,
      aiGenerated,
    });
  }

  async publishChatMessage(matchId: string, message: ChatMessageRecord) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'chat',
      matchId,
      message,
    });
  }

  async publishLeaderboard(matchId: string, leaderboard: LeaderboardEntry[]) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'leaderboard',
      matchId,
      leaderboard,
    });
  }

  async publishInningsSummary(matchId: string, summary: InningsSummaryRecord) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'innings_summary',
      matchId,
      summary,
    });
  }

  async publishPollUpdate(matchId: string, poll: Omit<PollSummary, 'userVote'>) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'poll_update',
      matchId,
      poll,
    });
  }

  async publishPresence(matchId: string) {
    await this.ensureSubscribed(matchId);
    await pubsub.publish(`${CHANNEL_PREFIX}${matchId}`, {
      type: 'presence',
      matchId,
      connectedClients: this.getClientCount(matchId),
    });
  }

  close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.wss?.close();
    this.wss = null;
  }
}

export const wsHub = new WebSocketHub();
