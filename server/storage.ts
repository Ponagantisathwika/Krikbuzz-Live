import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mongoose from 'mongoose';
import {
  BallModel,
  ChatMessageModel,
  InningsSummaryModel,
  MatchModel,
  ModerationLogModel,
  PollVoteModel,
  PredictionModel,
  UserModel,
} from './models.ts';
import type {
  AdminUserSummary,
  BallRecord,
  ChatMessageRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  ModerationLogRecord,
  PollSummary,
  PollVoteRecord,
  PredictionBucket,
  PredictionRecord,
  UserRecord,
  UserRole,
} from './types.ts';
import { scorePredictionBucket } from './scoring.ts';

interface LocalStoreData {
  users: UserRecord[];
  matches: MatchRecord[];
  balls: BallRecord[];
  predictions: PredictionRecord[];
  chatMessages: ChatMessageRecord[];
  moderationLogs: ModerationLogRecord[];
  inningsSummaries: InningsSummaryRecord[];
  pollVotes: PollVoteRecord[];
  sequences: Record<string, number>;
}

const DEFAULT_DEMO_MATCH: MatchRecord = {
  matchId: 'demo',
  title: 'Krikbuzz Premier T20 · Match 1',
  teamA: 'Mumbai Mariners',
  teamAShort: 'MM',
  teamB: 'Bengaluru Titans',
  teamBShort: 'BT',
  venue: 'Wankhede Stadium, Mumbai',
  format: 'T20',
  totalOvers: 20,
  status: 'live',
  currentInnings: 1,
  currentRound: 1,
  battingTeam: 'Mumbai Mariners',
  bowlingTeam: 'Bengaluru Titans',
  target: null,
  resultText: null,
  createdAt: new Date().toISOString(),
  rosterA: [
    'Rohan Sharma',
    'Ishan Verma',
    'Surya Nair',
    'Tilak Deshmukh',
    'Hardik Patel',
    'Tim Fraser',
    'Krunal Mehta',
    'Deepak Kulkarni',
    'Jasprit Bedi',
    'Trent Mercer',
    'Piyush Rao',
  ],
  rosterB: [
    'Virat Menon',
    'Faf du Plessis',
    'Rajat Joshi',
    'Glenn Cooper',
    'Dinesh Iyer',
    'Cameron Reid',
    'Mahipal Singh',
    'Mohammed Rafiq',
    'Yashvardhan Kapoor',
    'Josh Bennett',
    'Karn Tiwari',
  ],
  bowlersA: ['Jasprit Bedi', 'Trent Mercer', 'Hardik Patel', 'Deepak Kulkarni', 'Piyush Rao'],
  bowlersB: ['Mohammed Rafiq', 'Josh Bennett', 'Yashvardhan Kapoor', 'Glenn Cooper', 'Karn Tiwari'],
};

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'krikbuzz-store.json');

class StorageService {
  private mode: 'mongodb' | 'local' = 'local';
  private mongoConnected = false;
  private lastMongoError: string | null = null;
  private initPromise: Promise<void> | null = null;
  private localData: LocalStoreData = {
    users: [],
    matches: [],
    balls: [],
    predictions: [],
    chatMessages: [],
    moderationLogs: [],
    inningsSummaries: [],
    pollVotes: [],
    sequences: {},
  };
  private seqLocks = new Map<string, Promise<any>>();
  private customStoreFile: string | null = null;

  configureLocalFile(filePath: string) {
    this.customStoreFile = filePath;
  }

  private getStorePath(): string {
    return this.customStoreFile ?? STORE_FILE;
  }

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._doInit();
    return this.initPromise;
  }

  private validateMongoUri(rawUri: string): { uri: string | null; reason: string | null } {
    const unquoted = rawUri.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (!/^mongodb(\+srv)?:\/\//i.test(unquoted)) {
      return {
        uri: null,
        reason: 'MONGODB_URI must start with mongodb:// or mongodb+srv://.',
      };
    }

    const afterScheme = unquoted.replace(/^mongodb(\+srv)?:\/\//i, '');
    const authority = afterScheme.split('/')[0] ?? '';
    const lastAt = authority.lastIndexOf('@');
    if (lastAt >= 0) {
      const creds = authority.slice(0, lastAt);
      const colonIdx = creds.indexOf(':');
      const user = colonIdx >= 0 ? creds.slice(0, colonIdx) : creds;
      const pass = colonIdx >= 0 ? creds.slice(colonIdx + 1) : '';
      if (/^<.+>$/.test(user) || /^<.+>$/.test(pass)) {
        return {
          uri: null,
          reason:
            'MONGODB_URI still contains template placeholders (<db_username>:<db_password>). Replace them with your real Atlas database username and password (without angle brackets, URL-encoded).',
        };
      }
    }

    return { uri: unquoted, reason: null };
  }

  private async _doInit(): Promise<void> {
    const rawUri = process.env.MONGODB_URI?.trim();
    if (rawUri && !this.customStoreFile) {
      const { uri, reason } = this.validateMongoUri(rawUri);
      if (!uri) {
        this.lastMongoError = reason;
        console.warn('[Storage] Skipping MongoDB connection and using durable local JSON store:', reason);
      } else {
        try {
          await mongoose.connect(uri, {
            dbName: process.env.MONGODB_DB_NAME?.trim() || 'krikbuzz',
            serverSelectionTimeoutMS: 5000,
            maxPoolSize: 20,
          });
          this.mode = 'mongodb';
          this.mongoConnected = true;
          this.lastMongoError = null;

          mongoose.connection.on('disconnected', () => {
            this.mongoConnected = false;
          });
          mongoose.connection.on('reconnected', () => {
            this.mongoConnected = true;
            this.lastMongoError = null;
          });
          mongoose.connection.on('error', (err) => {
            this.lastMongoError = err.message.replace(/\/\/[^@]+@/, '//***@');
            console.error('[MongoDB] Connection error:', this.lastMongoError);
          });

          await Promise.all([
            UserModel.syncIndexes().catch(() => undefined),
            MatchModel.syncIndexes().catch(() => undefined),
            BallModel.syncIndexes().catch(() => undefined),
            PredictionModel.syncIndexes().catch(() => undefined),
            ChatMessageModel.syncIndexes().catch(() => undefined),
            InningsSummaryModel.syncIndexes().catch(() => undefined),
            PollVoteModel.syncIndexes().catch(() => undefined),
          ]);

          console.log('[Storage] Connected to MongoDB Atlas');
          await this.ensureDemoMatch();
          return;
        } catch (err: any) {
          const rawMsg = String(err?.message ?? err).replace(/\/\/[^@]+@/, '//***@');
          const isBadAuth = err?.code === 8000 || /bad auth|Authentication failed/i.test(rawMsg);
          const sanitized = isBadAuth
            ? `${rawMsg} Verify the Atlas Database Access username/password and URL-encode special characters in MONGODB_URI.`
            : rawMsg;
          this.lastMongoError = sanitized.slice(0, 260);
          console.warn('[Storage] MongoDB unavailable, using durable local JSON store:', this.lastMongoError);
        }
      }
    }

    this.mode = 'local';
    this.loadLocal();
    await this.ensureDemoMatch();
    console.log(`[Storage] Using durable local store at ${this.getStorePath()}`);
  }

  private loadLocal() {
    const file = this.getStorePath();
    try {
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
        this.localData = {
          users: parsed.users ?? [],
          matches: parsed.matches ?? [],
          balls: parsed.balls ?? [],
          predictions: parsed.predictions ?? [],
          chatMessages: parsed.chatMessages ?? [],
          moderationLogs: parsed.moderationLogs ?? [],
          inningsSummaries: parsed.inningsSummaries ?? [],
          pollVotes: parsed.pollVotes ?? [],
          sequences: parsed.sequences ?? {},
        };
      }
    } catch (err) {
      console.warn('[Storage] Failed to read local store, starting fresh:', err);
    }
  }

  private persistLocal() {
    const file = this.getStorePath();
    const dir = path.dirname(file);
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.localData), 'utf-8');
      fs.renameSync(tmp, file);
    } catch (err) {
      console.error('[Storage] Failed to persist local store:', err);
    }
  }

  getStatus() {
    return {
      mode: this.mode,
      connected: this.mode === 'mongodb' ? this.mongoConnected : true,
      label: this.mode === 'mongodb' ? 'MongoDB Atlas' : 'Local Persistent Store',
      configuredUri: Boolean(process.env.MONGODB_URI?.trim()),
      lastError: this.lastMongoError,
    };
  }

  // Serializes sequence generation per matchId within a process to prevent duplicate seq races
  private async withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.seqLocks.get(matchId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    this.seqLocks.set(matchId, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async ensureDemoMatch(): Promise<MatchRecord> {
    const existing = await this.getMatch('demo');
    if (existing) return existing;
    if (this.mode === 'mongodb') {
      const created = await MatchModel.findOneAndUpdate(
        { matchId: 'demo' },
        { $setOnInsert: DEFAULT_DEMO_MATCH },
        { upsert: true, new: true, lean: true }
      );
      return created as unknown as MatchRecord;
    }
    const copy: MatchRecord = structuredClone(DEFAULT_DEMO_MATCH);
    this.localData.matches.push(copy);
    this.localData.sequences[copy.matchId] = this.localData.sequences[copy.matchId] ?? 0;
    this.persistLocal();
    return copy;
  }

  // --- USERS ---
  async createUser(input: { name: string; email: string; passwordHash: string; role?: UserRole }): Promise<UserRecord> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const role: UserRole = input.role === 'admin' ? 'admin' : 'fan';
    const createdAt = new Date().toISOString();

    if (this.mode === 'mongodb') {
      const doc = await UserModel.create({
        name: input.name.trim(),
        email: normalizedEmail,
        passwordHash: input.passwordHash,
        role,
        createdAt,
      });
      return {
        id: doc._id.toString(),
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        role: doc.role,
        createdAt: doc.createdAt,
      };
    }

    if (this.localData.users.some((u) => u.email === normalizedEmail)) {
      const err: any = new Error('Email already registered');
      err.code = 11000;
      throw err;
    }
    const user: UserRecord = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      role,
      createdAt,
    };
    this.localData.users.push(user);
    this.persistLocal();
    return user;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (this.mode === 'mongodb') {
      const doc: any = await UserModel.findOne({ email: normalized }).lean();
      if (!doc) return null;
      return {
        id: doc._id.toString(),
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        role: doc.role,
        createdAt: doc.createdAt,
      };
    }
    return this.localData.users.find((u) => u.email === normalized) ?? null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    if (this.mode === 'mongodb') {
      if (!mongoose.isValidObjectId(id)) return null;
      const doc: any = await UserModel.findById(id).lean();
      if (!doc) return null;
      return {
        id: doc._id.toString(),
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        role: doc.role,
        createdAt: doc.createdAt,
      };
    }
    return this.localData.users.find((u) => u.id === id) ?? null;
  }

  async hasAdminUser(): Promise<boolean> {
    if (this.mode === 'mongodb') {
      const count = await UserModel.countDocuments({ role: 'admin' });
      return count > 0;
    }
    return this.localData.users.some((u) => u.role === 'admin');
  }

  async countUsers(): Promise<number> {
    if (this.mode === 'mongodb') return UserModel.countDocuments();
    return this.localData.users.length;
  }

  // --- MATCHES ---
  async getMatches(): Promise<MatchRecord[]> {
    if (this.mode === 'mongodb') {
      const docs = await MatchModel.find().sort({ createdAt: 1 }).lean();
      return docs as unknown as MatchRecord[];
    }
    return this.localData.matches.map((m) => ({ ...m }));
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await MatchModel.findOne({ matchId }).lean();
      return (doc as unknown as MatchRecord) ?? null;
    }
    const found = this.localData.matches.find((m) => m.matchId === matchId);
    return found ? { ...found } : null;
  }

  async updateMatch(matchId: string, patch: Partial<MatchRecord>): Promise<MatchRecord | null> {
    if (this.mode === 'mongodb') {
      const doc = await MatchModel.findOneAndUpdate({ matchId }, { $set: patch }, { new: true, lean: true });
      return (doc as unknown as MatchRecord) ?? null;
    }
    const idx = this.localData.matches.findIndex((m) => m.matchId === matchId);
    if (idx === -1) return null;
    this.localData.matches[idx] = { ...this.localData.matches[idx], ...patch };
    this.persistLocal();
    return { ...this.localData.matches[idx] };
  }

  // --- BALLS ---
  async getBallsSince(matchId: string, sinceSeq = 0, limit?: number): Promise<BallRecord[]> {
    const safeSince = Number.isFinite(sinceSeq) ? Math.max(0, Math.floor(sinceSeq)) : 0;
    const safeLimit =
      typeof limit === 'number' && Number.isFinite(limit) && limit > 0
        ? Math.min(1000, Math.floor(limit))
        : null;

    if (this.mode === 'mongodb') {
      if (safeSince === 0 && safeLimit !== null) {
        const docs: any[] = await BallModel.find({ matchId })
          .sort({ seq: -1 })
          .limit(safeLimit)
          .lean();
        return docs.reverse().map((d) => ({ ...d, id: d._id?.toString() }));
      }
      const query = BallModel.find({ matchId, seq: { $gt: safeSince } }).sort({ seq: 1 });
      if (safeLimit !== null) query.limit(safeLimit);
      const docs: any[] = await query.lean();
      return docs.map((d) => ({ ...d, id: d._id?.toString() }));
    }

    const filtered = this.localData.balls
      .filter((b) => b.matchId === matchId && b.seq > safeSince)
      .sort((a, b) => a.seq - b.seq);
    if (safeSince === 0 && safeLimit !== null) {
      return filtered.slice(-safeLimit).map((b) => ({ ...b }));
    }
    return (safeLimit !== null ? filtered.slice(0, safeLimit) : filtered).map((b) => ({ ...b }));
  }

  async getBallsForRound(matchId: string, round: number): Promise<BallRecord[]> {
    if (this.mode === 'mongodb') {
      const docs: any[] = await BallModel.find({ matchId, round }).sort({ seq: 1 }).lean();
      return docs.map((d) => ({ ...d, id: d._id?.toString() }));
    }
    return this.localData.balls
      .filter((b) => b.matchId === matchId && b.round === round)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async getLastSeq(matchId: string): Promise<number> {
    if (this.mode === 'mongodb') {
      const latest: any = await BallModel.findOne({ matchId }).sort({ seq: -1 }).select({ seq: 1 }).lean();
      return latest?.seq ?? 0;
    }
    const maxFromBalls = this.localData.balls
      .filter((b) => b.matchId === matchId)
      .reduce((max, b) => Math.max(max, b.seq), 0);
    return Math.max(this.localData.sequences[matchId] ?? 0, maxFromBalls);
  }

  async appendBall(matchId: string, ballData: Omit<BallRecord, 'seq' | 'id' | 'matchId'>): Promise<BallRecord> {
    return this.withMatchLock(matchId, async () => {
      if (this.mode === 'mongodb') {
        for (let attempt = 0; attempt < 5; attempt++) {
          const lastSeq = await this.getLastSeq(matchId);
          const nextSeq = lastSeq + 1;
          try {
            const created = await BallModel.create({
              ...ballData,
              matchId,
              seq: nextSeq,
            });
            const obj = created.toObject();
            return { ...obj, id: created._id.toString() } as BallRecord;
          } catch (err: any) {
            // Retry cleanly if a concurrent instance claimed nextSeq (E11000 unique index violation)
            if (err?.code === 11000 && attempt < 4) continue;
            throw err;
          }
        }
        throw new Error('Failed to allocate unique ball sequence number');
      }

      const lastSeq = await this.getLastSeq(matchId);
      const nextSeq = lastSeq + 1;
      const record: BallRecord = {
        ...ballData,
        id: crypto.randomUUID(),
        matchId,
        seq: nextSeq,
      };
      this.localData.sequences[matchId] = nextSeq;
      this.localData.balls.push(record);
      this.persistLocal();
      return { ...record };
    });
  }

  async updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string,
    aiGenerated: boolean
  ): Promise<BallRecord | null> {
    if (this.mode === 'mongodb') {
      const updated: any = await BallModel.findOneAndUpdate(
        { matchId, seq },
        { $set: { commentary, aiGenerated } },
        { new: true, lean: true }
      );
      return updated ? { ...updated, id: updated._id?.toString() } : null;
    }
    const idx = this.localData.balls.findIndex((b) => b.matchId === matchId && b.seq === seq);
    if (idx === -1) return null;
    this.localData.balls[idx] = { ...this.localData.balls[idx], commentary, aiGenerated };
    this.persistLocal();
    return { ...this.localData.balls[idx] };
  }

  async hasOverStarted(matchId: string, round: number, innings: number, over: number): Promise<boolean> {
    if (this.mode === 'mongodb') {
      const exists = await BallModel.exists({ matchId, round, innings, over });
      return Boolean(exists);
    }
    return this.localData.balls.some(
      (b) => b.matchId === matchId && b.round === round && b.innings === innings && b.over === over
    );
  }

  // --- PREDICTIONS ---
  async createPrediction(input: {
    matchId: string;
    round: number;
    userId: string;
    username: string;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<PredictionRecord> {
    const createdAt = new Date().toISOString();
    if (this.mode === 'mongodb') {
      const doc = await PredictionModel.create({
        ...input,
        points: null,
        actualRuns: null,
        actualBucket: null,
        status: 'pending',
        createdAt,
        settledAt: null,
      });
      const obj = doc.toObject();
      return { ...obj, id: doc._id.toString() } as PredictionRecord;
    }

    const dup = this.localData.predictions.find(
      (p) =>
        p.matchId === input.matchId &&
        p.round === input.round &&
        p.userId === input.userId &&
        p.innings === input.innings &&
        p.over === input.over
    );
    if (dup) {
      const err: any = new Error('Prediction already submitted for this over');
      err.code = 11000;
      throw err;
    }

    const record: PredictionRecord = {
      id: crypto.randomUUID(),
      ...input,
      points: null,
      actualRuns: null,
      actualBucket: null,
      status: 'pending',
      createdAt,
      settledAt: null,
    };
    this.localData.predictions.push(record);
    this.persistLocal();
    return { ...record };
  }

  async getPredictionsForUser(matchId: string, userId: string): Promise<PredictionRecord[]> {
    if (this.mode === 'mongodb') {
      const docs: any[] = await PredictionModel.find({ matchId, userId }).sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({ ...d, id: d._id?.toString() }));
    }
    return this.localData.predictions
      .filter((p) => p.matchId === matchId && p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ ...p }));
  }

  /**
   * Idempotently settles all pending predictions for a completed over.
   * Only records currently in status="pending" are transitioned to status="settled".
   */
  async settleOverPredictions(
    matchId: string,
    round: number,
    innings: number,
    over: number,
    actualRuns: number
  ): Promise<number> {
    const settledAt = new Date().toISOString();

    if (this.mode === 'mongodb') {
      const pending: any[] = await PredictionModel.find({
        matchId,
        round,
        innings,
        over,
        status: 'pending',
      }).lean();

      let count = 0;
      for (const pred of pending) {
        const result = scorePredictionBucket(pred.bucket as PredictionBucket, actualRuns);
        const updated = await PredictionModel.findOneAndUpdate(
          { _id: pred._id, status: 'pending' },
          {
            $set: {
              points: result.points,
              actualRuns,
              actualBucket: result.actualBucket,
              status: 'settled',
              settledAt,
            },
          },
          { new: true }
        );
        if (updated) count += 1;
      }
      return count;
    }

    let count = 0;
    for (let i = 0; i < this.localData.predictions.length; i++) {
      const p = this.localData.predictions[i];
      if (
        p.matchId === matchId &&
        p.round === round &&
        p.innings === innings &&
        p.over === over &&
        p.status === 'pending'
      ) {
        const result = scorePredictionBucket(p.bucket, actualRuns);
        this.localData.predictions[i] = {
          ...p,
          points: result.points,
          actualRuns,
          actualBucket: result.actualBucket,
          status: 'settled',
          settledAt,
        };
        count += 1;
      }
    }
    if (count > 0) this.persistLocal();
    return count;
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    let predictions: PredictionRecord[];
    if (this.mode === 'mongodb') {
      const docs: any[] = await PredictionModel.find({ matchId, status: 'settled' }).lean();
      predictions = docs.map((d) => ({ ...d, id: d._id?.toString() }));
    } else {
      predictions = this.localData.predictions.filter((p) => p.matchId === matchId && p.status === 'settled');
    }

    const byUser = new Map<string, Omit<LeaderboardEntry, 'rank'>>();
    for (const p of predictions) {
      let entry = byUser.get(p.userId);
      if (!entry) {
        entry = {
          userId: p.userId,
          name: p.username,
          totalPoints: 0,
          correctPredictions: 0,
          adjacentPredictions: 0,
          totalPredictions: 0,
        };
        byUser.set(p.userId, entry);
      }
      entry.totalPoints += p.points ?? 0;
      entry.totalPredictions += 1;
      if (p.points === 10) entry.correctPredictions += 1;
      if (p.points === 3) entry.adjacentPredictions += 1;
    }

    return Array.from(byUser.values())
      .sort((a, b) => {
        if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
        if (b.correctPredictions !== a.correctPredictions) return b.correctPredictions - a.correctPredictions;
        return a.name.localeCompare(b.name);
      })
      .map((entry, idx) => ({ rank: idx + 1, ...entry }));
  }

  // --- CHAT ---
  async addChatMessage(input: Omit<ChatMessageRecord, 'id'>): Promise<ChatMessageRecord> {
    if (this.mode === 'mongodb') {
      const doc = await ChatMessageModel.create(input);
      const obj = doc.toObject();
      return { ...obj, id: doc._id.toString() } as ChatMessageRecord;
    }
    const record: ChatMessageRecord = {
      id: crypto.randomUUID(),
      ...input,
    };
    this.localData.chatMessages.push(record);
    if (this.localData.chatMessages.length > 500) {
      this.localData.chatMessages = this.localData.chatMessages.slice(-500);
    }
    this.persistLocal();
    return { ...record };
  }

  async getChatMessages(matchId: string, limit = 60): Promise<ChatMessageRecord[]> {
    if (this.mode === 'mongodb') {
      const docs: any[] = await ChatMessageModel.find({ matchId }).sort({ timestamp: -1 }).limit(limit).lean();
      return docs.reverse().map((d) => ({ ...d, id: d._id?.toString() }));
    }
    return this.localData.chatMessages
      .filter((m) => m.matchId === matchId)
      .slice(-limit)
      .map((m) => ({ ...m }));
  }

  // --- MODERATION LOGS ---
  async addModerationLog(input: Omit<ModerationLogRecord, 'id'>): Promise<ModerationLogRecord> {
    if (this.mode === 'mongodb') {
      const doc = await ModerationLogModel.create(input);
      const obj = doc.toObject();
      return { ...obj, id: doc._id.toString() } as ModerationLogRecord;
    }
    const record: ModerationLogRecord = {
      id: crypto.randomUUID(),
      ...input,
    };
    this.localData.moderationLogs.push(record);
    if (this.localData.moderationLogs.length > 200) {
      this.localData.moderationLogs = this.localData.moderationLogs.slice(-200);
    }
    this.persistLocal();
    return { ...record };
  }

  async getModerationLogs(matchId: string, limit = 50): Promise<ModerationLogRecord[]> {
    if (this.mode === 'mongodb') {
      const docs: any[] = await ModerationLogModel.find({ matchId }).sort({ timestamp: -1 }).limit(limit).lean();
      return docs.map((d) => ({ ...d, id: d._id?.toString() }));
    }
    return this.localData.moderationLogs
      .filter((m) => m.matchId === matchId)
      .slice(-limit)
      .reverse()
      .map((m) => ({ ...m }));
  }

  // --- INNINGS SUMMARIES (G2) ---
  async saveInningsSummary(input: Omit<InningsSummaryRecord, 'id'>): Promise<InningsSummaryRecord> {
    if (this.mode === 'mongodb') {
      const doc: any = await InningsSummaryModel.findOneAndUpdate(
        { matchId: input.matchId, round: input.round, innings: input.innings },
        { $set: input },
        { upsert: true, new: true, lean: true }
      );
      return { ...doc, id: doc._id?.toString() } as InningsSummaryRecord;
    }
    const existingIdx = this.localData.inningsSummaries.findIndex(
      (s) => s.matchId === input.matchId && s.round === input.round && s.innings === input.innings
    );
    const record: InningsSummaryRecord = {
      id: existingIdx >= 0 ? this.localData.inningsSummaries[existingIdx].id : crypto.randomUUID(),
      ...input,
    };
    if (existingIdx >= 0) {
      this.localData.inningsSummaries[existingIdx] = record;
    } else {
      this.localData.inningsSummaries.push(record);
    }
    this.persistLocal();
    return { ...record };
  }

  async getInningsSummaries(matchId: string, round?: number): Promise<InningsSummaryRecord[]> {
    if (this.mode === 'mongodb') {
      const filter: any = { matchId };
      if (typeof round === 'number') filter.round = round;
      const docs: any[] = await InningsSummaryModel.find(filter).sort({ createdAt: -1 }).lean();
      return docs.map((d) => ({ ...d, id: d._id?.toString() }));
    }
    return this.localData.inningsSummaries
      .filter((s) => s.matchId === matchId && (typeof round !== 'number' || s.round === round))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }));
  }

  // --- ADMIN USER MANAGEMENT ---
  async listUsersWithStats(matchId: string): Promise<AdminUserSummary[]> {
    let users: UserRecord[];
    let preds: PredictionRecord[];
    if (this.mode === 'mongodb') {
      const [userDocs, predDocs] = await Promise.all([
        UserModel.find().sort({ createdAt: -1 }).lean() as Promise<any[]>,
        PredictionModel.find({ matchId }).lean() as Promise<any[]>,
      ]);
      users = userDocs.map((d) => ({
        id: d._id.toString(),
        name: d.name,
        email: d.email,
        passwordHash: d.passwordHash,
        role: d.role,
        createdAt: d.createdAt,
      }));
      preds = predDocs.map((d) => ({ ...d, id: d._id?.toString() }));
    } else {
      users = [...this.localData.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      preds = this.localData.predictions.filter((p) => p.matchId === matchId);
    }

    const statsByUser = new Map<string, { totalPredictions: number; totalPoints: number }>();
    for (const p of preds) {
      const cur = statsByUser.get(p.userId) ?? { totalPredictions: 0, totalPoints: 0 };
      cur.totalPredictions += 1;
      cur.totalPoints += p.points ?? 0;
      statsByUser.set(p.userId, cur);
    }

    return users.map((u) => {
      const st = statsByUser.get(u.id) ?? { totalPredictions: 0, totalPoints: 0 };
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt,
        totalPredictions: st.totalPredictions,
        totalPoints: st.totalPoints,
      };
    });
  }

  async updateUserRole(userId: string, role: UserRole): Promise<UserRecord | null> {
    if (this.mode === 'mongodb') {
      if (!mongoose.isValidObjectId(userId)) return null;
      const doc: any = await UserModel.findByIdAndUpdate(userId, { $set: { role } }, { new: true, lean: true });
      if (!doc) return null;
      return {
        id: doc._id.toString(),
        name: doc.name,
        email: doc.email,
        passwordHash: doc.passwordHash,
        role: doc.role,
        createdAt: doc.createdAt,
      };
    }
    const idx = this.localData.users.findIndex((u) => u.id === userId);
    if (idx === -1) return null;
    this.localData.users[idx] = { ...this.localData.users[idx], role };
    this.persistLocal();
    return { ...this.localData.users[idx] };
  }

  // --- FAN POLLS ---
  async submitPollVote(matchId: string, round: number, userId: string, option: string): Promise<void> {
    const createdAt = new Date().toISOString();
    if (this.mode === 'mongodb') {
      await PollVoteModel.findOneAndUpdate(
        { matchId, round, userId },
        { $set: { option, createdAt } },
        { upsert: true, new: true }
      );
      return;
    }
    const existingIdx = this.localData.pollVotes.findIndex(
      (v) => v.matchId === matchId && v.round === round && v.userId === userId
    );
    if (existingIdx >= 0) {
      this.localData.pollVotes[existingIdx] = { ...this.localData.pollVotes[existingIdx], option, createdAt };
    } else {
      this.localData.pollVotes.push({
        id: crypto.randomUUID(),
        matchId,
        round,
        userId,
        option,
        createdAt,
      });
    }
    this.persistLocal();
  }

  async getPollSummary(match: MatchRecord, userId?: string | null): Promise<PollSummary> {
    let votes: PollVoteRecord[];
    if (this.mode === 'mongodb') {
      const docs: any[] = await PollVoteModel.find({
        matchId: match.matchId,
        round: match.currentRound,
      }).lean();
      votes = docs.map((d) => ({ ...d, id: d._id?.toString() }));
    } else {
      votes = this.localData.pollVotes.filter(
        (v) => v.matchId === match.matchId && v.round === match.currentRound
      );
    }

    const totalVotes = votes.length;
    const defs = [
      { id: 'teamA', label: match.teamA },
      { id: 'teamB', label: match.teamB },
      { id: 'tie', label: 'Super Over / Tie' },
    ];
    const counts = new Map<string, number>();
    let userVote: string | null = null;
    for (const v of votes) {
      counts.set(v.option, (counts.get(v.option) ?? 0) + 1);
      if (userId && v.userId === userId) userVote = v.option;
    }

    return {
      matchId: match.matchId,
      round: match.currentRound,
      question: `Who will win ${match.teamAShort} vs ${match.teamBShort}?`,
      options: defs.map((opt) => {
        const count = counts.get(opt.id) ?? 0;
        return {
          id: opt.id,
          label: opt.label,
          votes: count,
          percentage: totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0,
        };
      }),
      totalVotes,
      userVote,
    };
  }

  async resetForTests(localFile: string) {
    this.mode = 'local';
    this.mongoConnected = false;
    this.customStoreFile = localFile;
    this.localData = {
      users: [],
      matches: [],
      balls: [],
      predictions: [],
      chatMessages: [],
      moderationLogs: [],
      inningsSummaries: [],
      pollVotes: [],
      sequences: {},
    };
    this.initPromise = Promise.resolve();
    await this.ensureDemoMatch();
  }
}

export const storage = new StorageService();
