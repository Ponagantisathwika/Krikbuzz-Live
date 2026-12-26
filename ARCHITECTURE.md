# Krikbuzz Live — Architecture & Technical Walkthrough

## 1. System Architecture

```
┌───────────────────────────┐
│   React 19 + Tailwind     │
│   useMatchSocket (/ws)    │
│   In-Memory JWT Bearer    │
└─────────────┬─────────────┘
              │ HTTP REST (/api/*) & WebSocket (/ws?matchId=demo&since=seq)
┌─────────────▼───────────────────────────────────────────┐
│              Node.js + Express HTTP Server              │
│  ┌──────────────┐  ┌───────────────┐  ┌──────────────┐  │
│  │ Auth & RBAC  │  │ REST API      │  │ WebSocketHub │  │
│  │ bcrypt + JWT │  │ Contract      │  │ (ws library) │  │
│  └──────────────┘  └───────┬───────┘  └──────▲───────┘  │
│                            │                 │          │
│  ┌─────────────────────────▼─────────────────┴───────┐  │
│  │   MatchSimulator (3s server loop) & Scoring       │  │
│  └─────────────────────────┬─────────────────────────┘  │
└────────────────────────────┼────────────────────────────┘
         ┌───────────────────┼───────────────────┐
         ▼                   ▼                   ▼
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
│ MongoDB Atlas / │ │ Redis Pub/Sub   │ │ Google Gemini   │
│ Mongoose Models │ │ (optional G1)   │ │ (@google/genai) │
│ (or .data JSON) │ │ multi-instance  │ │ Commentary/Mod/ │
└─────────────────┘ └─────────────────┘ │ Ask the Match   │
                                        └─────────────────┘
```

## 2. Database Schema & Invariants

| Collection | Key Fields | Indexes / Guarantees |
|---|---|---|
| `users` | `name`, `email`, `passwordHash`, `role`, `createdAt` | Unique index on `email`; public signup enforces `role: "fan"` |
| `matches` | `matchId`, `teamA`, `teamB`, `venue`, `status`, `currentInnings`, `currentRound`, `target` | Unique index on `matchId` (`"demo"`) |
| `balls` | `matchId`, `round`, `innings`, `over`, `ball`, `runs`, `wickets`, `extras`, `extraType`, `deliveryType`, `commentary`, `seq`, `timestamp` | Unique compound index `(matchId, seq)` prevents duplicate sequence numbers |
| `predictions` | `matchId`, `round`, `userId`, `innings`, `over`, `bucket`, `points`, `status` | Unique index `(matchId, round, userId, innings, over)` prevents duplicate picks |
| `chatmessages` | `matchId`, `userId`, `username`, `text`, `timestamp` | Indexed by `(matchId, timestamp)` |
| `moderationlogs` | `matchId`, `userId`, `category`, `reason`, `snippet`, `source`, `timestamp` | Audit trail for blocked messages (never shown in public chat) |
| `inningssummaries` | `matchId`, `round`, `innings`, `summary`, `highlights`, `aiGenerated` | Unique index `(matchId, round, innings)` |

## 3. Reconnection & Missed-Ball Replay Mechanism

A classic real-time bug occurs when a ball arrives between the DB query for missed balls and subscribing to the live channel. `server/wsHub.ts` prevents both lost balls and duplicate balls with a **buffer-then-drain** state machine:

1. Client opens `/ws?matchId=demo&since=<lastSeq>`.
2. Server immediately registers the socket in `replaying = true` mode with an empty `pendingBuffer`.
3. Server queries storage for all deliveries where `seq > since`, sorted strictly ascending by `seq`.
4. Any live ball broadcast while the async query executes is pushed into that socket's `pendingBuffer`.
5. Server sends a `sync` message with the current scoreboard snapshot, then replays every missed ball in order while advancing `lastSentSeq`.
6. Server switches `replaying = false`, sorts `pendingBuffer` by `seq`, drops any event with `seq <= lastSentSeq`, and flushes remaining live deliveries.
7. On the client, `useMatchSocket` tracks a `Set<number>` of seen `seq` values for end-to-end idempotency.

## 4. Preventing Duplicate Sequence Numbers

- Within a single process, `storage.appendBall()` serializes writes per `matchId` using an async FIFO lock queue (`seqLocks`).
- Across multiple instances on MongoDB Atlas, the unique compound index `{ matchId: 1, seq: 1 }` rejects concurrent collisions (`E11000`), triggering a clean retry reading the latest `seq` before insert.
- Every ball is **persisted before it is broadcast** over WebSocket.

## 5. Grounded AI & Non-Blocking Commentary

- **Non-blocking delivery pipeline**: Simulator saves the ball -> settles predictions -> broadcasts `{ type: "ball" }` over WebSocket immediately -> fires Gemini commentary generation asynchronously -> updates DB and emits `{ type: "commentary_update" }` when ready.
- **Strict grounding in Ask the Match**: `buildMatchFactContext()` serializes the actual match scoreboard, batter table, bowler table, extras, boundary totals, and recent overs from stored deliveries. Gemini receives a system instruction forbidding invention of stats or players.
- **Graceful fallback**: If `GEMINI_API_KEY` is missing or an upstream error occurs, crisp deterministic rule-based commentary, local abuse/spam moderation, and direct factual scoreboard answers keep the app 100% functional.

## 6. Prediction Locking & Idempotent Settlement

- Before inserting a prediction, the server checks `storage.hasOverStarted(matchId, round, innings, over)`. Any delivery recorded for that over permanently locks new picks (`HTTP 409`).
- When the 6th legal delivery of an over completes, `settleOverPredictions()` atomically transitions records from `status: "pending"` to `status: "settled"`, awarding `10` (exact), `3` (adjacent), or `0` (opposite). Re-running settlement finds zero `pending` rows, making duplicate awards impossible.

## 7. Horizontal Scaling (100,000 Fans Strategy)

- **Multi-instance broadcast (G1)**: Setting `REDIS_URL` switches `server/pubsub.ts` from the in-process `EventEmitter` to Redis Pub/Sub. Every backend instance subscribes to `krikbuzz:match:<id>` and fans out locally.
- **Scaling to 100k concurrent fans**:
  1. Run one dedicated simulator leader (via Redis lock or singleton worker) writing to MongoDB Atlas and publishing to Redis.
  2. Horizontally autoscale stateless Express/WS fanout nodes behind a WebSocket-capable load balancer (Cloud Run / ALB / NGINX with sticky/L4 upgrade).
  3. Serve initial history snapshots from a short-TTL Redis cache or read replicas so cold reconnect storms do not hit primary storage.
  4. Partition match rooms by channel and batch non-critical updates (presence counts, commentary enrichments).
## Technical Trade-offs

1. **WebSockets:** Used for real-time match updates instead of repeated HTTP polling, improving update responsiveness.
2. **MongoDB:** Provides flexible document storage for users, matches, predictions, and application data.
3. **Rule-Based Commentary:** Provides fallback commentary when Gemini AI services are unavailable.
4. **AI Integration:** Google Gemini enhances match insights, while API usage is controlled to manage service limits.
5. **Deployment:** Render provides application hosting, with the consideration that free services may sleep during periods of inactivity.
