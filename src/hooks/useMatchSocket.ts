import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  PollSummary,
  ScoreboardSnapshot,
} from '../types';

export type WsStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface UseMatchSocketOptions {
  matchId: string;
  enabled?: boolean;
  onBall?: (ball: BallRecord, scoreboard?: ScoreboardSnapshot, replay?: boolean) => void;
  onSync?: (payload: {
    scoreboard: ScoreboardSnapshot;
    connectedClients: number;
    replayCount: number;
  }) => void;
  onCommentaryUpdate?: (seq: number, commentary: string, aiGenerated: boolean) => void;
  onChat?: (message: ChatMessage) => void;
  onLeaderboard?: (leaderboard: LeaderboardEntry[]) => void;
  onInningsSummary?: (summary: InningsSummary) => void;
  onPollUpdate?: (poll: Omit<PollSummary, 'userVote'>) => void;
  onPresence?: (connectedClients: number) => void;
}

export function useMatchSocket({
  matchId,
  enabled = true,
  onBall,
  onSync,
  onCommentaryUpdate,
  onChat,
  onLeaderboard,
  onInningsSummary,
  onPollUpdate,
  onPresence,
}: UseMatchSocketOptions) {
  const [status, setStatus] = useState<WsStatus>('connecting');
  const [lastSeq, setLastSeq] = useState(0);
  const [replayCount, setReplayCount] = useState(0);
  const [connectedClients, setConnectedClients] = useState(1);

  const lastSeqRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const disposedRef = useRef(false);
  const seenSeqRef = useRef<Set<number>>(new Set());

  const callbacksRef = useRef({
    onBall,
    onSync,
    onCommentaryUpdate,
    onChat,
    onLeaderboard,
    onInningsSummary,
    onPollUpdate,
    onPresence,
  });
  callbacksRef.current = {
    onBall,
    onSync,
    onCommentaryUpdate,
    onChat,
    onLeaderboard,
    onInningsSummary,
    onPollUpdate,
    onPresence,
  };

  const connect = useCallback(() => {
    if (disposedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;

    setStatus(retryRef.current > 0 ? 'reconnecting' : 'connecting');

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      const pingInterval = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25000);

      ws.onopen = () => {
        retryRef.current = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (!data || typeof data !== 'object') return;

          if (data.type === 'sync') {
            if (typeof data.connectedClients === 'number') setConnectedClients(data.connectedClients);
            if (typeof data.replayCount === 'number' && data.replayCount > 0) {
              setReplayCount(data.replayCount);
            }
            if (data.scoreboard) {
              callbacksRef.current.onSync?.({
                scoreboard: data.scoreboard,
                connectedClients: data.connectedClients ?? 1,
                replayCount: data.replayCount ?? 0,
              });
            }
          } else if (data.type === 'ball' && data.ball) {
            const seq: number = data.seq ?? data.ball.seq;
            // Strict idempotent deduplication guard against replay/live overlap
            if (seenSeqRef.current.has(seq)) return;
            seenSeqRef.current.add(seq);
            if (seenSeqRef.current.size > 1500) {
              const sorted = Array.from(seenSeqRef.current).sort((a, b) => a - b);
              seenSeqRef.current = new Set(sorted.slice(-800));
            }
            if (seq > lastSeqRef.current) {
              lastSeqRef.current = seq;
              setLastSeq(seq);
            }
            callbacksRef.current.onBall?.(data.ball, data.scoreboard, Boolean(data.replay));
          } else if (data.type === 'commentary_update') {
            callbacksRef.current.onCommentaryUpdate?.(data.seq, data.commentary, Boolean(data.aiGenerated));
          } else if (data.type === 'chat' && data.message) {
            callbacksRef.current.onChat?.(data.message);
          } else if (data.type === 'leaderboard' && Array.isArray(data.leaderboard)) {
            callbacksRef.current.onLeaderboard?.(data.leaderboard);
          } else if (data.type === 'innings_summary' && data.summary) {
            callbacksRef.current.onInningsSummary?.(data.summary);
          } else if (data.type === 'poll_update' && data.poll) {
            callbacksRef.current.onPollUpdate?.(data.poll);
          } else if (data.type === 'presence' && typeof data.connectedClients === 'number') {
            setConnectedClients(data.connectedClients);
            callbacksRef.current.onPresence?.(data.connectedClients);
          }
        } catch {
          // Ignore malformed WS frame safely
        }
      };

      ws.onclose = () => {
        window.clearInterval(pingInterval);
        wsRef.current = null;
        if (disposedRef.current) return;
        setStatus('reconnecting');
        const delay = Math.min(8000, 1000 * Math.pow(1.6, retryRef.current));
        retryRef.current += 1;
        timerRef.current = window.setTimeout(() => {
          connect();
        }, delay);
      };

      ws.onerror = () => {
        // onclose will trigger reconnection cleanly
      };
    } catch {
      setStatus('offline');
    }
  }, [matchId]);

  // Allows testing or manually triggering a reconnect & missed-ball replay from the UI
  const reconnect = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    retryRef.current = 1;
    window.setTimeout(() => connect(), 250);
  }, [connect]);

  // Seed already-fetched HTTP balls so WS starts from the right seq with zero duplicates
  const registerKnownSeqs = useCallback((seqs: number[]) => {
    let maxSeq = lastSeqRef.current;
    for (const s of seqs) {
      seenSeqRef.current.add(s);
      if (s > maxSeq) maxSeq = s;
    }
    if (maxSeq > lastSeqRef.current) {
      lastSeqRef.current = maxSeq;
      setLastSeq(maxSeq);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    disposedRef.current = false;
    connect();

    const handleOnline = () => {
      if (!disposedRef.current && (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN)) {
        retryRef.current = 0;
        connect();
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      disposedRef.current = true;
      window.removeEventListener('online', handleOnline);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect, enabled]);

  return {
    status,
    lastSeq,
    replayCount,
    connectedClients,
    reconnect,
    registerKnownSeqs,
  };
}
