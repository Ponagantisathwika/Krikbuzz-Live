import mongoose, { Schema } from 'mongoose';

const UserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan', required: true },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'users', versionKey: false }
);

const MatchSchema = new Schema(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    teamA: { type: String, required: true },
    teamAShort: { type: String, required: true },
    teamB: { type: String, required: true },
    teamBShort: { type: String, required: true },
    venue: { type: String, required: true },
    format: { type: String, default: 'T20' },
    totalOvers: { type: Number, default: 20 },
    status: { type: String, enum: ['live', 'innings_break', 'completed'], default: 'live' },
    currentInnings: { type: Number, default: 1 },
    currentRound: { type: Number, default: 1 },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    target: { type: Number, default: null },
    resultText: { type: String, default: null },
    rosterA: { type: [String], default: [] },
    rosterB: { type: [String], default: [] },
    bowlersA: { type: [String], default: [] },
    bowlersB: { type: [String], default: [] },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'matches', versionKey: false }
);

const BallSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    round: { type: Number, required: true, default: 1 },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    ball: { type: Number, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true, default: 0 },
    wicketKind: { type: String, default: null },
    extras: { type: Number, required: true, default: 0 },
    extraType: { type: String, enum: ['none', 'wide', 'no_ball', 'bye', 'leg_bye'], default: 'none' },
    deliveryType: { type: String, enum: ['legal', 'wide', 'no_ball'], default: 'legal' },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    commentary: { type: String, required: true },
    aiGenerated: { type: Boolean, default: false },
    seq: { type: Number, required: true },
    timestamp: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'balls', versionKey: false }
);

// Guarantees unique strictly increasing sequence numbers per match
BallSchema.index({ matchId: 1, seq: 1 }, { unique: true });
BallSchema.index({ matchId: 1, round: 1, innings: 1, over: 1 });

const PredictionSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    round: { type: Number, required: true, default: 1 },
    userId: { type: String, required: true },
    username: { type: String, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    points: { type: Number, default: null },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+', null], default: null },
    status: { type: String, enum: ['pending', 'settled'], default: 'pending' },
    createdAt: { type: String, default: () => new Date().toISOString() },
    settledAt: { type: String, default: null },
  },
  { collection: 'predictions', versionKey: false }
);

// Prevents duplicate predictions for the same user, match round, innings, and over
PredictionSchema.index({ matchId: 1, round: 1, userId: 1, innings: 1, over: 1 }, { unique: true });

const ChatMessageSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    username: { type: String, required: true },
    text: { type: String, required: true },
    timestamp: { type: String, default: () => new Date().toISOString() },
    moderated: { type: Boolean, default: true },
  },
  { collection: 'chatmessages', versionKey: false }
);
ChatMessageSchema.index({ matchId: 1, timestamp: -1 });

const ModerationLogSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    username: { type: String, required: true },
    category: { type: String, required: true },
    reason: { type: String, required: true },
    snippet: { type: String, required: true },
    source: { type: String, enum: ['gemini', 'fallback'], default: 'gemini' },
    timestamp: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'moderationlogs', versionKey: false }
);

const InningsSummarySchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    round: { type: Number, required: true, default: 1 },
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    score: { type: String, required: true },
    overs: { type: String, required: true },
    runRate: { type: String, required: true },
    summary: { type: String, required: true },
    highlights: { type: [String], default: [] },
    aiGenerated: { type: Boolean, default: false },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'inningssummaries', versionKey: false }
);
InningsSummarySchema.index({ matchId: 1, round: 1, innings: 1 }, { unique: true });

const PollVoteSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    round: { type: Number, required: true, default: 1 },
    userId: { type: String, required: true },
    option: { type: String, required: true },
    createdAt: { type: String, default: () => new Date().toISOString() },
  },
  { collection: 'pollvotes', versionKey: false }
);
PollVoteSchema.index({ matchId: 1, round: 1, userId: 1 }, { unique: true });

export const UserModel = mongoose.models.User || mongoose.model('User', UserSchema);
export const MatchModel = mongoose.models.Match || mongoose.model('Match', MatchSchema);
export const BallModel = mongoose.models.Ball || mongoose.model('Ball', BallSchema);
export const PredictionModel = mongoose.models.Prediction || mongoose.model('Prediction', PredictionSchema);
export const ChatMessageModel = mongoose.models.ChatMessage || mongoose.model('ChatMessage', ChatMessageSchema);
export const ModerationLogModel = mongoose.models.ModerationLog || mongoose.model('ModerationLog', ModerationLogSchema);
export const InningsSummaryModel = mongoose.models.InningsSummary || mongoose.model('InningsSummary', InningsSummarySchema);
export const PollVoteModel = mongoose.models.PollVote || mongoose.model('PollVote', PollVoteSchema);
