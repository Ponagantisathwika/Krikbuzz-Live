export type ScreenId =
  | 'landing'
  | 'dashboard'
  | 'commentary'
  | 'predictions'
  | 'leaderboard'
  | 'chat'
  | 'ask'
  | 'admin'
  | 'profile'
  | 'login'
  | 'signup';

export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt?: string;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface MatchInfo {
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
  scoreboard: ScoreboardSnapshot;
  connectedClients: number;
  inningsSummaries: InningsSummary[];
}

export interface BallRecord {
  id?: string;
  matchId: string;
  round: number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  wickets: number;
  wicketKind?: string | null;
  extras: number;
  extraType: 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';
  deliveryType: 'legal' | 'wide' | 'no_ball';
  batter: string;
  nonStriker: string;
  bowler: string;
  commentary: string;
  aiGenerated?: boolean;
  seq: number;
  timestamp: string;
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
  currentOverNumber: number;
  nextPredictableOver: number;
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
    extraType: BallRecord['extraType'];
    deliveryType: BallRecord['deliveryType'];
  }>;
  striker: BatterStats | null;
  nonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  innings1: InningsScoreboard | null;
  innings2: InningsScoreboard | null;
  lastSeq: number;
  status: MatchInfo['status'];
  resultText: string | null;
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

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  adjacentPredictions: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  username: string;
  text: string;
  timestamp: string;
  moderated: boolean;
}

export interface InningsSummary {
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

export interface RuntimeStatus {
  storage: { mode: string; connected: boolean; label: string; configuredUri: boolean; lastError?: string | null };
  pubsub: { mode: string; label: string; configuredUrl: boolean; lastError?: string | null };
  geminiConfigured: boolean;
  gemini?: { configured: boolean; available: boolean; coolingDown: boolean };
  simulator: { running: boolean; intervalMs: number; totalSimulated: number; coolingDown: boolean };
  connectedClients: number;
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
}

export interface PollSummary {
  matchId: string;
  round: number;
  question: string;
  options: Array<{ id: string; label: string; votes: number; percentage: number }>;
  totalVotes: number;
  userVote: string | null;
}

export interface MatchAnalysis {
  matchId: string;
  round: number;
  lastSeq: number;
  currentInnings: number;
  phases: Array<{
    label: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  }>;
  topBatters: Array<BatterStats & { team: string; innings: number }>;
  topBowlers: Array<BowlerStats & { team: string; innings: number }>;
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
