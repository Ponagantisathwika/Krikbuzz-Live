export type UserRole = 'fan' | 'admin';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt?: string;
}

export type ExtraType = 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';
export type DeliveryType = 'legal' | 'wide' | 'no_ball';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface MatchRecord {
  matchId: string;
  title: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  venue: string;
  format: string;
  totalOvers: number;
  status: 'live' | 'innings_break' | 'completed';
  currentInnings: number;
  currentRound: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
  resultText: string | null;
  createdAt: string;
  rosterA: string[];
  rosterB: string[];
  bowlersA: string[];
  bowlersB: string[];
}

export interface BallRecord {
  id?: string;
  matchId: string;
  round: number;
  innings: number;
  over: number; // 1-indexed over number (e.g. Over 1 = balls 0.1 to 0.6)
  ball: number; // Legal ball count within the over (1..6, or current count on extras)
  runs: number; // Runs credited to batter (for normal/no-ball) or 0 on wides/byes/leg-byes
  wickets: number; // 0 or 1
  wicketKind?: string | null;
  extras: number; // Extra runs added to team total
  extraType: ExtraType;
  deliveryType: DeliveryType;
  batter: string;
  nonStriker: string;
  bowler: string;
  commentary: string;
  aiGenerated?: boolean;
  seq: number; // Strictly increasing per matchId
  timestamp: string;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  round: number;
  userId: string;
  username: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  status: 'pending' | 'settled';
  createdAt: string;
  settledAt?: string | null;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  username: string;
  text: string;
  timestamp: string;
  moderated: boolean;
}

export interface ModerationLogRecord {
  id: string;
  matchId: string;
  userId: string;
  username: string;
  category: string;
  reason: string;
  snippet: string;
  source: 'gemini' | 'fallback';
  timestamp: string;
}

export interface InningsSummaryRecord {
  id: string;
  matchId: string;
  round: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  score: string;
  overs: string;
  runRate: string;
  summary: string;
  highlights: string[];
  aiGenerated: boolean;
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  economy: number;
}

export interface OverSummary {
  innings: number;
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  balls: string[];
  bowler: string;
}

export interface InningsScoreboard {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  batters: BatterStats[];
  bowlers: BowlerStats[];
  topScorer: { name: string; runs: number; balls: number } | null;
  overSummaries: OverSummary[];
}

export interface ScoreboardSnapshot {
  matchId: string;
  round: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
  overs: string;
  currentOverNumber: number; // 1-indexed over currently being bowled (or next if over just ended)
  nextPredictableOver: number; // Next over that has NOT started yet
  runRate: number;
  requiredRunRate: number | null;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  fours: number;
  sixes: number;
  extras: InningsScoreboard['extras'];
  recentBalls: Array<{
    seq: number;
    label: string;
    overLabel: string;
    runs: number;
    extras: number;
    wickets: number;
    extraType: ExtraType;
    deliveryType: DeliveryType;
  }>;
  striker: BatterStats | null;
  nonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  innings1: InningsScoreboard | null;
  innings2: InningsScoreboard | null;
  lastSeq: number;
  status: MatchRecord['status'];
  resultText: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  adjacentPredictions: number;
  totalPredictions: number;
}

export interface PollVoteRecord {
  id: string;
  matchId: string;
  round: number;
  userId: string;
  option: string;
  createdAt: string;
}

export interface PollSummary {
  matchId: string;
  round: number;
  question: string;
  options: Array<{ id: string; label: string; votes: number; percentage: number }>;
  totalVotes: number;
  userVote: string | null;
}

export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
  totalPredictions: number;
  totalPoints: number;
}
