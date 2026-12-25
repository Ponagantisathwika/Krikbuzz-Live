import 'dotenv/config';
import http from 'http';
import path from 'path';
import fs from 'fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import { storage } from './server/storage.ts';
import { pubsub } from './server/pubsub.ts';
import { wsHub } from './server/wsHub.ts';
import { simulator } from './server/simulator.ts';
import {
  hashPassword,
  verifyPassword,
  signToken,
  sanitizeUser,
  requireAuth,
  requireAdmin,
  verifyAdminPasscode,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { buildScoreboardSnapshot } from './server/scoring.ts';
import {
  answerMatchQuestion,
  generateInningsSummary,
  getGeminiStatus,
  isGeminiConfigured,
  moderateChatMessage,
} from './server/gemini.ts';
import { verifyToken } from './server/auth.ts';
import type { PredictionBucket, UserRole } from './server/types.ts';

const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Rate limiter for fan chat: max 5 messages per user in 10 seconds
const chatRateWindow = new Map<string, number[]>();
const lastChatText = new Map<string, { text: string; ts: number }>();

function checkChatRateLimit(userId: string): boolean {
  const now = Date.now();
  const windowMs = 10_000;
  const timestamps = (chatRateWindow.get(userId) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= 5) {
    chatRateWindow.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  chatRateWindow.set(userId, timestamps);
  return true;
}

// Generic sliding-window IP rate limiter for auth and AI endpoints
const ipRateBuckets = new Map<string, number[]>();
function createIpRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const list = (ipRateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= maxRequests) {
      ipRateBuckets.set(key, list);
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    list.push(now);
    ipRateBuckets.set(key, list);
    next();
  };
}

// Periodic cleanup so long-running production servers never leak rate-limit memory
const rateCleanupTimer = setInterval(() => {
  const now = Date.now();
  chatRateWindow.forEach((list, key) => {
    const active = list.filter((t) => now - t < 15_000);
    if (active.length === 0) chatRateWindow.delete(key);
    else chatRateWindow.set(key, active);
  });
  lastChatText.forEach((val, key) => {
    if (now - val.ts > 15_000) lastChatText.delete(key);
  });
  ipRateBuckets.forEach((list, key) => {
    const active = list.filter((t) => now - t < 120_000);
    if (active.length === 0) ipRateBuckets.delete(key);
    else ipRateBuckets.set(key, active);
  });
}, 5 * 60 * 1000);
rateCleanupTimer.unref?.();

export function createApp() {
  const app = express();
  app.set('trust proxy', true);

  app.use(
    cors({
      origin: (origin, cb) => {
        // Allow same-origin / server-to-server requests or exact matching hosts
        if (!origin) return cb(null, true);
        try {
          const parsed = new URL(origin);
          const host = parsed.hostname;
          if (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host.endsWith('.run.app') ||
            (process.env.APP_URL && origin === new URL(process.env.APP_URL).origin)
          ) {
            return cb(null, true);
          }
        } catch {
          return cb(null, false);
        }
        return cb(null, false);
      },
      credentials: false,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const authRateLimit = createIpRateLimiter('auth', 30, 60_000);
  const askRateLimit = createIpRateLimiter('ask', 20, 60_000);

  // =========================================================
  // HEALTH CHECK (Required exact contract)
  // =========================================================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // Public runtime capabilities status (no secrets leaked)
  app.get('/api/status', async (_req: Request, res: Response) => {
    const gemini = getGeminiStatus();
    res.json({
      storage: storage.getStatus(),
      pubsub: pubsub.getStatus(),
      geminiConfigured: gemini.configured,
      gemini,
      simulator: simulator.getStatus(),
      connectedClients: wsHub.getTotalClientCount(),
      hasAdmin: await storage.hasAdminUser(),
      adminPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    });
  });

  // =========================================================
  // M1: AUTHENTICATION AND ROLES
  // =========================================================
  app.post('/api/auth/signup', authRateLimit, async (req: Request, res: Response) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!name || name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (!password || password.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      // SECURITY: Always assign 'fan' on public signup; never trust req.body.role
      const passwordHash = await hashPassword(password);
      const user = await storage.createUser({ name, email, passwordHash, role: 'fan' });
      const token = signToken(user);

      res.status(201).json({ token, user: sanitizeUser(user) });
    } catch (err: any) {
      if (err?.code === 11000) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      console.error('[Auth Signup] Error:', err);
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  app.post('/api/auth/login', authRateLimit, async (req: Request, res: Response) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const user = await storage.findUserByEmail(email);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const match = await verifyPassword(password, user.passwordHash);
      if (!match) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const token = signToken(user);
      res.json({ token, user: sanitizeUser(user) });
    } catch (err) {
      console.error('[Auth Login] Error:', err);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  // Protected user profile endpoint
  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const user = await storage.findUserById(req.user!.sub);
      if (!user) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const predictions = await storage.getPredictionsForUser('demo', user.id);
      const totalPoints = predictions.reduce((sum, p) => sum + (p.points ?? 0), 0);
      const correctCount = predictions.filter((p) => p.points === 10).length;
      res.json({
        user: sanitizeUser(user),
        stats: {
          totalPredictions: predictions.length,
          correctPredictions: correctCount,
          totalPoints,
        },
        recentPredictions: predictions.slice(0, 15),
      });
    } catch (err) {
      console.error('[Auth Me] Error:', err);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // First-run Admin bootstrap/claim route (locks permanently once claimed or when ADMIN_PASSCODE is set)
  app.post('/api/auth/claim-admin', authRateLimit, async (req: Request, res: Response) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';

      const passcodeConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
      const alreadyHasAdmin = await storage.hasAdminUser();

      if (passcodeConfigured) {
        if (!verifyAdminPasscode(passcode)) {
          res.status(403).json({ error: 'Invalid admin passcode.' });
          return;
        }
      } else if (alreadyHasAdmin) {
        res.status(403).json({ error: 'Admin account has already been configured. Please sign in.' });
        return;
      }

      if (!name || name.length < 2 || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
        res.status(400).json({ error: 'Valid name, email, and password (8+ chars) are required.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const user = await storage.createUser({ name, email, passwordHash, role: 'admin' });
      const token = signToken(user);
      res.status(201).json({ token, user: sanitizeUser(user) });
    } catch (err: any) {
      if (err?.code === 11000) {
        res.status(409).json({ error: 'That email is already registered.' });
        return;
      }
      console.error('[Claim Admin] Error:', err);
      res.status(500).json({ error: 'Unable to set up admin account.' });
    }
  });

  // =========================================================
  // M2: MATCHES, LIVE SCOREBOARD & BALL FEED
  // =========================================================
  app.get('/api/matches', async (_req: Request, res: Response) => {
    try {
      const matches = await storage.getMatches();
      const enriched = await Promise.all(
        matches.map(async (m) => {
          const roundBalls = await storage.getBallsForRound(m.matchId, m.currentRound);
          const scoreboard = buildScoreboardSnapshot(m, roundBalls);
          const summaries = await storage.getInningsSummaries(m.matchId, m.currentRound);
          return {
            ...m,
            scoreboard,
            connectedClients: wsHub.getClientCount(m.matchId),
            inningsSummaries: summaries,
          };
        })
      );
      res.json({ matches: enriched });
    } catch (err) {
      console.error('[Matches] Error:', err);
      res.status(500).json({ error: 'Unable to fetch matches.' });
    }
  });

  app.get('/api/matches/:id/balls', async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const sinceRaw = req.query.since;
      const limitRaw = req.query.limit;
      const since = typeof sinceRaw === 'string' ? Math.max(0, Number.parseInt(sinceRaw, 10) || 0) : 0;
      const limit =
        typeof limitRaw === 'string' && Number.parseInt(limitRaw, 10) > 0
          ? Math.min(1000, Number.parseInt(limitRaw, 10))
          : undefined;

      const match = await storage.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match "${matchId}" not found.` });
        return;
      }

      const balls = await storage.getBallsSince(matchId, since, limit);
      // Exact contract: { balls: [] }
      res.json({ balls });
    } catch (err) {
      console.error('[Balls] Error:', err);
      res.status(500).json({ error: 'Unable to retrieve ball history.' });
    }
  });

  app.get('/api/matches/:id/summaries', async (req: Request, res: Response) => {
    try {
      const summaries = await storage.getInningsSummaries(req.params.id);
      res.json({ summaries });
    } catch (err) {
      console.error('[Summaries] Error:', err);
      res.status(500).json({ error: 'Unable to load innings summaries.' });
    }
  });

  // Live Fan Poll (persisted in MongoDB, 1 vote per user per match round, live WS updates)
  app.get('/api/matches/:id/poll', async (req: Request, res: Response) => {
    try {
      const match = await storage.getMatch(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      let userId: string | null = null;
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const claims = verifyToken(authHeader.slice(7));
        if (claims) userId = claims.sub;
      }
      const poll = await storage.getPollSummary(match, userId);
      res.json({ poll });
    } catch (err) {
      console.error('[Poll GET] Error:', err);
      res.status(500).json({ error: 'Unable to load match poll.' });
    }
  });

  app.post('/api/matches/:id/poll/vote', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const match = await storage.getMatch(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const option = typeof req.body?.option === 'string' ? req.body.option.trim() : '';
      if (!['teamA', 'teamB', 'tie'].includes(option)) {
        res.status(400).json({ error: 'Please select a valid poll option.' });
        return;
      }
      await storage.submitPollVote(match.matchId, match.currentRound, req.user!.sub, option);
      const poll = await storage.getPollSummary(match, req.user!.sub);
      const { userVote: _ignored, ...publicPoll } = poll;
      await wsHub.publishPollUpdate(match.matchId, publicPoll);
      res.json({ poll });
    } catch (err) {
      console.error('[Poll Vote] Error:', err);
      res.status(500).json({ error: 'Unable to record your vote.' });
    }
  });

  // Grounded Player & Phase Analysis strictly derived from stored match deliveries
  app.get('/api/matches/:id/analysis', async (req: Request, res: Response) => {
    try {
      const match = await storage.getMatch(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const roundBalls = await storage.getBallsForRound(match.matchId, match.currentRound);
      const sb = buildScoreboardSnapshot(match, roundBalls);
      const activeInn = sb.currentInnings === 2 ? sb.innings2 : sb.innings1;

      const phaseBuckets = [
        { label: 'Powerplay (Ov 1–6)', from: 1, to: 6 },
        { label: 'Middle Overs (Ov 7–15)', from: 7, to: 15 },
        { label: 'Death Overs (Ov 16–20)', from: 16, to: 20 },
      ].map((ph) => {
        const overs = (activeInn?.overSummaries ?? []).filter((o) => o.over >= ph.from && o.over <= ph.to);
        const runs = overs.reduce((s, o) => s + o.runs, 0);
        const wickets = overs.reduce((s, o) => s + o.wickets, 0);
        const legalBalls = overs.reduce((s, o) => s + o.legalBalls, 0);
        return {
          label: ph.label,
          runs,
          wickets,
          overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
          runRate: legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0,
        };
      });

      const batters = [
        ...(sb.innings1?.batters ?? []).map((b) => ({ ...b, team: match.teamAShort, innings: 1 })),
        ...(sb.innings2?.batters ?? []).map((b) => ({ ...b, team: match.teamBShort, innings: 2 })),
      ].sort((a, b) => b.runs - a.runs);

      const bowlers = [
        ...(sb.innings1?.bowlers ?? []).map((bw) => ({ ...bw, team: match.teamBShort, innings: 1 })),
        ...(sb.innings2?.bowlers ?? []).map((bw) => ({ ...bw, team: match.teamAShort, innings: 2 })),
      ].sort((a, b) => (b.wickets !== a.wickets ? b.wickets - a.wickets : a.economy - b.economy));

      res.json({
        matchId: match.matchId,
        round: match.currentRound,
        lastSeq: sb.lastSeq,
        currentInnings: sb.currentInnings,
        phases: phaseBuckets,
        topBatters: batters.slice(0, 8),
        topBowlers: bowlers.slice(0, 8),
      });
    } catch (err) {
      console.error('[Analysis] Error:', err);
      res.status(500).json({ error: 'Unable to compute match analysis.' });
    }
  });

  // =========================================================
  // M4: PREDICTIONS AND LEADERBOARD
  // =========================================================
  app.get('/api/matches/:id/predictions/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const predictions = await storage.getPredictionsForUser(req.params.id, req.user!.sub);
      res.json({ predictions });
    } catch (err) {
      res.status(500).json({ error: 'Unable to load your predictions.' });
    }
  });

  app.post('/api/matches/:id/predictions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const matchId = req.params.id;
      const match = await storage.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match "${matchId}" not found.` });
        return;
      }

      const innings = Number(req.body?.innings);
      const over = Number(req.body?.over);
      const bucket = typeof req.body?.bucket === 'string' ? (req.body.bucket.trim() as PredictionBucket) : null;

      if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
        res.status(400).json({ error: 'Innings must be 1 or 2.' });
        return;
      }
      if (!Number.isInteger(over) || over < 1 || over > match.totalOvers) {
        res.status(400).json({ error: `Over must be an integer between 1 and ${match.totalOvers}.` });
        return;
      }
      if (!bucket || !['0-5', '6-10', '11+'].includes(bucket)) {
        res.status(400).json({ error: 'Bucket must be one of "0-5", "6-10", or "11+".' });
        return;
      }

      // Lock rule: Predictions cannot be submitted or modified once that over/innings has started or ended
      if (
        match.status === 'completed' ||
        innings < match.currentInnings ||
        (match.status === 'innings_break' && innings === 1)
      ) {
        res.status(409).json({ error: 'This innings has already ended; predictions are locked.' });
        return;
      }
      const started = await storage.hasOverStarted(matchId, match.currentRound, innings, over);
      if (started) {
        res.status(409).json({ error: `Over ${over} has already started. Predictions for this over are locked.` });
        return;
      }

      const prediction = await storage.createPrediction({
        matchId,
        round: match.currentRound,
        userId: req.user!.sub,
        username: req.user!.name,
        innings,
        over,
        bucket,
      });

      res.status(201).json({ prediction });
    } catch (err: any) {
      if (err?.code === 11000) {
        res.status(409).json({ error: 'You have already submitted a prediction for this over.' });
        return;
      }
      console.error('[Prediction] Error:', err);
      res.status(500).json({ error: 'Unable to submit prediction.' });
    }
  });

  app.get('/api/matches/:id/leaderboard', async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const leaderboard = await storage.getLeaderboard(matchId);
      res.json({ leaderboard });
    } catch (err) {
      console.error('[Leaderboard] Error:', err);
      res.status(500).json({ error: 'Unable to fetch leaderboard.' });
    }
  });

  // =========================================================
  // M5: FAN CHAT WITH RATE LIMITING & GEMINI AI MODERATION
  // =========================================================
  app.get('/api/matches/:id/chat', async (req: Request, res: Response) => {
    try {
      const messages = await storage.getChatMessages(req.params.id, 60);
      res.json({ messages });
    } catch (err) {
      console.error('[Chat GET] Error:', err);
      res.status(500).json({ error: 'Unable to fetch chat history.' });
    }
  });

  app.post('/api/matches/:id/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const matchId = req.params.id;
      const match = await storage.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match "${matchId}" not found.` });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text || text.length < 1 || text.length > 300) {
        res.status(400).json({ error: 'Message text must be between 1 and 300 characters.' });
        return;
      }

      // Rate limit: 5 messages per 10 seconds per user
      if (!checkChatRateLimit(req.user!.sub)) {
        res.status(429).json({ error: 'Rate limit exceeded: maximum 5 messages per 10 seconds.' });
        return;
      }

      // Duplicate spam guard (5 second window)
      const prev = lastChatText.get(req.user!.sub);
      if (prev && prev.text.toLowerCase() === text.toLowerCase() && Date.now() - prev.ts < 5000) {
        res.status(429).json({ error: 'Please wait a moment before sending the same message again.' });
        return;
      }

      // AI Moderation via Gemini (returns HTTP 422 on blocked content, never stores in accepted chat)
      const verdict = await moderateChatMessage(text);
      if (!verdict.allowed) {
        await storage.addModerationLog({
          matchId,
          userId: req.user!.sub,
          username: req.user!.name,
          category: verdict.category,
          reason: verdict.reason,
          snippet: text.slice(0, 60) + (text.length > 60 ? '...' : ''),
          source: verdict.source,
          timestamp: new Date().toISOString(),
        });
        res.status(422).json({
          error: verdict.reason,
          category: verdict.category,
          blocked: true,
        });
        return;
      }

      lastChatText.set(req.user!.sub, { text, ts: Date.now() });

      const message = await storage.addChatMessage({
        matchId,
        userId: req.user!.sub,
        username: req.user!.name,
        text,
        timestamp: new Date().toISOString(),
        moderated: true,
      });

      await wsHub.publishChatMessage(matchId, message);
      res.status(201).json({ message });
    } catch (err) {
      console.error('[Chat POST] Error:', err);
      res.status(500).json({ error: 'Unable to send chat message.' });
    }
  });

  // =========================================================
  // M6: ASK THE MATCH AI
  // =========================================================
  app.post('/api/matches/:id/ask', askRateLimit, async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      if (!question || question.length < 3 || question.length > 400) {
        res.status(400).json({ error: 'Please enter a match question (3–400 characters).' });
        return;
      }

      const match = await storage.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match "${matchId}" not found.` });
        return;
      }

      const roundBalls = await storage.getBallsForRound(matchId, match.currentRound);
      const scoreboard = buildScoreboardSnapshot(match, roundBalls);
      const result = await answerMatchQuestion(question, match, scoreboard, roundBalls);

      // Required exact contract includes { answer: "..." }
      res.json({
        answer: result.answer,
        grounded: result.grounded,
        source: result.source,
        lastSeq: scoreboard.lastSeq,
      });
    } catch (err) {
      console.error('[Ask AI] Error:', err);
      res.status(500).json({ error: 'Unable to answer your question right now.' });
    }
  });

  // =========================================================
  // ADMIN-ONLY SIMULATION & DASHBOARD ENDPOINTS
  // =========================================================
  app.post('/api/matches/:id/simulate', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const matchId = req.params.id;
      const action = typeof req.body?.action === 'string' ? req.body.action : 'step';

      if (action === 'pause') {
        simulator.setPaused(true);
        res.json({ ok: true, simulator: simulator.getStatus() });
        return;
      }
      if (action === 'resume') {
        simulator.setPaused(false);
        res.json({ ok: true, simulator: simulator.getStatus() });
        return;
      }

      const outcome = typeof req.body?.outcome === 'string' ? req.body.outcome : undefined;
      const forceReset = action === 'reset';

      const result = await simulator.step(matchId, { outcome, forceReset });
      if (!result) {
        res.status(409).json({ error: 'Match not found or delivery already being generated.' });
        return;
      }
      res.json({
        ok: true,
        ball: result.ball,
        scoreboard: result.scoreboard,
        simulator: simulator.getStatus(),
      });
    } catch (err) {
      console.error('[Simulate] Error:', err);
      res.status(500).json({ error: 'Unable to simulate delivery.' });
    }
  });

  app.get('/api/admin/overview', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const match = await storage.getMatch('demo');
      const roundBalls = match ? await storage.getBallsForRound('demo', match.currentRound) : [];
      const scoreboard = match ? buildScoreboardSnapshot(match, roundBalls) : null;
      const moderationLogs = await storage.getModerationLogs('demo', 50);
      const userCount = await storage.countUsers();
      const leaderboard = await storage.getLeaderboard('demo');

      res.json({
        match,
        scoreboard,
        moderationLogs,
        userCount,
        connectedClients: wsHub.getClientCount('demo'),
        totalConnectedClients: wsHub.getTotalClientCount(),
        simulator: simulator.getStatus(),
        storage: storage.getStatus(),
        pubsub: pubsub.getStatus(),
        geminiConfigured: isGeminiConfigured(),
        gemini: getGeminiStatus(),
        leaderboardSize: leaderboard.length,
        totalBallsInRound: roundBalls.length,
        lastSeq: await storage.getLastSeq('demo'),
      });
    } catch (err) {
      console.error('[Admin Overview] Error:', err);
      res.status(500).json({ error: 'Unable to load admin overview.' });
    }
  });

  app.get('/api/admin/users', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const users = await storage.listUsersWithStats('demo');
      res.json({ users });
    } catch (err) {
      console.error('[Admin Users] Error:', err);
      res.status(500).json({ error: 'Unable to load user list.' });
    }
  });

  app.patch('/api/admin/users/:id/role', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const targetId = req.params.id;
      const role = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'fan' ? 'fan' : null;
      if (!role) {
        res.status(400).json({ error: 'Role must be "fan" or "admin".' });
        return;
      }
      if (targetId === req.user!.sub && role !== 'admin') {
        res.status(400).json({ error: 'You cannot remove your own administrator role.' });
        return;
      }
      const updated = await storage.updateUserRole(targetId, role as UserRole);
      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ user: sanitizeUser(updated) });
    } catch (err) {
      console.error('[Admin Role Update] Error:', err);
      res.status(500).json({ error: 'Unable to update user role.' });
    }
  });

  app.patch('/api/admin/matches/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const matchId = req.params.id;
      const match = await storage.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const patch: Partial<typeof match> = {};
      if (typeof req.body?.title === 'string') {
        const title = req.body.title.trim();
        if (title.length < 3 || title.length > 80) {
          res.status(400).json({ error: 'Match title must be between 3 and 80 characters.' });
          return;
        }
        patch.title = title;
      }
      if (typeof req.body?.venue === 'string') {
        const venue = req.body.venue.trim();
        if (venue.length < 3 || venue.length > 80) {
          res.status(400).json({ error: 'Venue must be between 3 and 80 characters.' });
          return;
        }
        patch.venue = venue;
      }
      if (Object.keys(patch).length === 0) {
        res.status(400).json({ error: 'No valid match fields provided.' });
        return;
      }
      const updated = await storage.updateMatch(matchId, patch);
      res.json({ match: updated });
    } catch (err) {
      console.error('[Admin Match Update] Error:', err);
      res.status(500).json({ error: 'Unable to update match details.' });
    }
  });

  app.post('/api/matches/:id/summary', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const match = await storage.getMatch(req.params.id);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const roundBalls = await storage.getBallsForRound(match.matchId, match.currentRound);
      const sb = buildScoreboardSnapshot(match, roundBalls);
      const targetInn = req.body?.innings === 1 ? sb.innings1 : req.body?.innings === 2 ? sb.innings2 : (sb.currentInnings === 2 ? sb.innings2 : sb.innings1);
      if (!targetInn || targetInn.legalBalls === 0) {
        res.status(400).json({ error: 'No deliveries recorded for that innings yet.' });
        return;
      }
      const generated = await generateInningsSummary(match, targetInn);
      const saved = await storage.saveInningsSummary({
        matchId: match.matchId,
        round: match.currentRound,
        innings: targetInn.innings,
        battingTeam: targetInn.battingTeam,
        bowlingTeam: targetInn.bowlingTeam,
        score: `${targetInn.runs}/${targetInn.wickets}`,
        overs: targetInn.overs,
        runRate: targetInn.runRate.toFixed(2),
        summary: generated.summary,
        highlights: generated.highlights,
        aiGenerated: generated.aiGenerated,
        createdAt: new Date().toISOString(),
      });
      await wsHub.publishInningsSummary(match.matchId, saved);
      res.status(201).json({ summary: saved });
    } catch (err) {
      console.error('[Generate Summary] Error:', err);
      res.status(500).json({ error: 'Unable to generate innings summary.' });
    }
  });

  // Safe JSON error handler for API routes
  app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}

async function bootstrap() {
  await storage.init();
  await pubsub.init();

  const app = createApp();
  const server = http.createServer(app);

  // Attach native WebSocket server at /ws on the same HTTP server (port 3000)
  wsHub.attach(server, '/ws');

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Krikbuzz Live] Server listening on http://localhost:${PORT} (WS at /ws)`);
    // Start continuous server-side demo simulator automatically on server boot
    simulator.start(3000);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[Krikbuzz Live] Received ${signal}, shutting down gracefully...`);
    simulator.stop();
    wsHub.close();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref?.();
  };
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
}

// Only auto-start when executed directly (allows automated tests to import createApp cleanly)
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.mjs'));

if (isDirectRun) {
  bootstrap().catch((err) => {
    console.error('[Fatal] Failed to start Krikbuzz Live server:', err);
    process.exit(1);
  });
}
