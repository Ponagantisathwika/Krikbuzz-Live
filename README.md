# Krikbuzz Live — Full-Stack Real-Time Cricket Match Centre with AI

Krikbuzz Live is a production-ready, full-stack cricket match centre built for live multi-user viewing over native WebSockets (`ws`), backed by MongoDB Atlas / Mongoose (with automatic durable local fallback for zero-config preview environments), JWT + bcrypt authentication with server-side RBAC, next-over predictions with idempotent settlement, AI-moderated fan chat, and Gemini AI commentary and grounded Q&A.

## Features

- **M1 · Authentication & Roles**: Bcrypt password hashing, JWT Bearer tokens, public signup locked to the `fan` role, server-side admin RBAC, user profile stats, and one-time first-run admin setup.
- **M2 · Live Cricket Feed & Scoreboard**: Always-live demo match (`matchId: "demo"`). Every delivery is persisted with strictly increasing sequence numbers (`seq`). Scoreboard totals, overs, legal balls, extras (wides, no-balls, byes, leg-byes), run rate, required run rate, batters, bowlers, and boundaries are calculated directly from stored delivery records.
- **M3 · Native WebSocket Realtime & Replay**: Real `ws` server mounted at `/ws?matchId=<id>&since=<seq>`. Stores balls before broadcasting, supports automatic client reconnection with exponential backoff, buffers live events during database replay to eliminate gaps and duplicates, and replays every missed ball in exact ascending `seq` order.
- **Automatic Live Ball Simulator**: Runs continuously on the server (1 delivery every 3 seconds) even with zero connected clients. Transitions cleanly between innings and rounds while keeping `seq` monotonic.
- **M4 · Predictions & Leaderboard**: Authenticated fans pick `0-5`, `6-10`, or `11+` runs before an over starts. Predictions lock when the over begins, unique constraints block duplicate picks, and settled overs award **10 pts** (exact), **3 pts** (adjacent), or **0 pts** (opposite) idempotently with live WebSocket leaderboard broadcasts.
- **M5 · Fan Chat with AI Moderation & Rate Limiting**: Authenticated real-time chat capped at 5 messages per user per 10 seconds (HTTP `429`). Gemini AI (plus deterministic local fallback) blocks abusive/spam messages with HTTP `422` and logs moderation events for admins without saving rejected text to public chat.
- **M6 · Gemini AI Integration (`@google/genai` Interactions API)**:
  - **AI Ball-by-Ball Commentary**: Asynchronous, non-blocking commentary line per delivery with rule-based fallback.
  - **Ask the Match**: Answers questions strictly from factual match data retrieved from storage; never fabricates scores or player statistics.
  - **Innings Summary (G2)**: Automatically generates a 1-sentence summary and 3 factual highlights when an innings concludes.
- **G1 · Redis Pub/Sub Scaling**: Optional `REDIS_URL` enables multi-instance WebSocket broadcasting via Redis Pub/Sub, falling back to an in-process event bus when omitted.

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, native browser `WebSocket`
- **Backend**: Node.js, Express 4, TypeScript (`tsx` in dev, `esbuild` bundle in prod)
- **Realtime**: Native `ws` WebSocket server + optional `redis` Pub/Sub
- **Database**: MongoDB Atlas via `mongoose` (unique indexes on `(matchId, seq)` and `(matchId, round, userId, innings, over)`), with durable local JSON fallback in `.data/krikbuzz-store.json` when `MONGODB_URI` is unset
- **Auth**: `bcryptjs`, `jsonwebtoken`
- **AI**: Google Gemini API (`@google/genai`, `ai.interactions.create`, model `gemini-helium`)

## Project Structure

```
├── server.ts                  # Express app, REST API contract, Vite/static mounting, HTTP + WS bootstrap
├── server/
│   ├── types.ts               # Shared backend domain types
│   ├── models.ts              # Mongoose schemas & unique indexes
│   ├── storage.ts             # MongoDB Atlas repository + local persistent fallback
│   ├── auth.ts                # bcrypt hashing, JWT tokens, requireAuth & requireAdmin middleware
│   ├── scoring.ts             # Pure cricket scoring, overs, extras, and prediction bucket math
│   ├── pubsub.ts              # Optional Redis Pub/Sub scaling bus (G1)
│   ├── gemini.ts              # Server-side Gemini commentary, moderation, Q&A & innings summary
│   ├── wsHub.ts               # Native ws server with zero-gap replay/live buffer sync
│   └── simulator.ts           # Automatic 3s server-side demo match ball generator
├── src/
│   ├── App.tsx                # Workspace shell, navigation rail, live WS hook integration
│   ├── types.ts               # Frontend types
│   ├── lib/api.ts             # Fetch wrapper with in-memory JWT Bearer token
│   ├── hooks/useMatchSocket.ts# Auto-reconnecting WS hook with sequence deduplication
│   └── components/            # All 11 responsive screens
├── tests/
│   └── krikbuzz.test.ts       # Automated unit + integration tests (node:test)
├── ARCHITECTURE.md            # Detailed architecture, data flow & scaling docs
└── .env.example               # Required environment variable placeholders
```

## Environment Variables

Copy `.env.example` to `.env` (never commit `.env`):

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | For live AI | Server-side Gemini API key (configured via Secrets in AI Studio) |
| `MONGODB_URI` | For Atlas | MongoDB Atlas connection string (uses local `.data/` store if unset) |
| `JWT_SECRET` | Production | Random secret for signing JWT tokens (ephemeral crypto fallback in dev) |
| `REDIS_URL` | Optional | Redis URL for multi-instance WebSocket Pub/Sub scaling (G1) |
| `ADMIN_PASSCODE` | Optional | Server passcode for admin registration (first-run claim locks automatically otherwise) |
| `PORT` | Optional | Server port (defaults to `3000`) |

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The live `demo` match simulator and WebSocket server start automatically.

## Testing

```bash
npm test
```

Tests verify scoring rules (wides, no-balls, overs, run rate, wickets), prediction bucket math, signup/login/RBAC enforcement, duplicate prediction rejection, multi-client WebSocket broadcasts, missed-ball replay on reconnect, HTTP 422 chat moderation, HTTP 429 rate limiting, and grounded Ask the Match responses.

## Production Build

```bash
npm run build
npm start
```

## Required API Contract

| Method | Endpoint | Auth | Notes |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` account, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Verifies bcrypt password, returns `{ token, user }` |
| `GET` | `/api/auth/me` | Bearer | Profile info & user prediction history |
| `GET` | `/api/matches` | Public | Match list with computed live scoreboards |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [] }` strictly after `since` |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (locks when over starts) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Live ranked prediction leaderboard |
| `GET` | `/api/matches/:id/chat` | Public | Recent moderated fan chat history |
| `POST` | `/api/matches/:id/chat` | Bearer | `{ text }` (429 rate limit, 422 AI moderation block) |
| `POST` | `/api/matches/:id/ask` | Public | `{ question }` -> `{ answer, grounded, source }` |
| `POST` | `/api/matches/:id/simulate` | Admin | Manual ball trigger, pause/resume, or round reset |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Replays missed balls then streams `{ type: "ball", seq, ... }` |
