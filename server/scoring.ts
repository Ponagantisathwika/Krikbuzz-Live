import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  InningsScoreboard,
  MatchRecord,
  OverSummary,
  PredictionBucket,
  ScoreboardSnapshot,
} from './types.ts';

/**
 * Formats legal ball count into standard cricket overs notation (e.g. 14 -> "2.2").
 * Wides and no-balls are NOT included in legalBalls.
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInOver = safeBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

/**
 * Calculates cricket run rate as runs per 6 legal deliveries, rounded to 2 decimals.
 */
export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((totalRuns / legalBalls) * 6).toFixed(2));
}

export function isLegalDelivery(ball: Pick<BallRecord, 'deliveryType' | 'extraType'>): boolean {
  return ball.deliveryType === 'legal' && ball.extraType !== 'wide' && ball.extraType !== 'no_ball';
}

export function getBallTotalRuns(ball: Pick<BallRecord, 'runs' | 'extras'>): number {
  return (Number(ball.runs) || 0) + (Number(ball.extras) || 0);
}

export function formatBallLabel(ball: Pick<BallRecord, 'runs' | 'extras' | 'wickets' | 'extraType' | 'deliveryType'>): string {
  if (ball.wickets > 0) {
    return ball.extraType === 'no_ball' ? 'W+NB' : ball.extraType === 'wide' ? 'W+WD' : 'W';
  }
  if (ball.extraType === 'wide') {
    const extraRun = Math.max(0, ball.extras - 1);
    return extraRun > 0 ? `${1 + extraRun}WD` : 'WD';
  }
  if (ball.extraType === 'no_ball') {
    return ball.runs > 0 ? `${ball.runs}+NB` : 'NB';
  }
  if (ball.extraType === 'bye') {
    return `${ball.extras}B`;
  }
  if (ball.extraType === 'leg_bye') {
    return `${ball.extras}LB`;
  }
  return String(ball.runs);
}

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(predicted: PredictionBucket, actualRuns: number): {
  points: number;
  actualBucket: PredictionBucket;
  outcome: 'correct' | 'adjacent' | 'incorrect';
} {
  const actualBucket = bucketForRuns(actualRuns);
  if (predicted === actualBucket) {
    return { points: 10, actualBucket, outcome: 'correct' };
  }
  const order: PredictionBucket[] = ['0-5', '6-10', '11+'];
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actualBucket));
  if (diff === 1) {
    return { points: 3, actualBucket, outcome: 'adjacent' };
  }
  return { points: 0, actualBucket, outcome: 'incorrect' };
}

export function calculateInningsScoreboard(
  innings: number,
  battingTeam: string,
  bowlingTeam: string,
  balls: BallRecord[]
): InningsScoreboard {
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<number, OverSummary>();

  const ensureBatter = (name: string): BatterStats => {
    let entry = batterMap.get(name);
    if (!entry) {
      entry = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: false, dismissal: null };
      batterMap.set(name, entry);
    }
    return entry;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let entry = bowlerMap.get(name);
    if (!entry) {
      entry = { name, legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, wides: 0, noBalls: 0, economy: 0 };
      bowlerMap.set(name, entry);
    }
    return entry;
  };

  for (const ball of sorted) {
    const ballRuns = getBallTotalRuns(ball);
    const legal = isLegalDelivery(ball);
    runs += ballRuns;
    wickets += ball.wickets > 0 ? 1 : 0;
    if (legal) {
      legalBalls += 1;
    }

    extras.total += ball.extras || 0;
    if (ball.extraType === 'wide') extras.wides += ball.extras || 0;
    if (ball.extraType === 'no_ball') extras.noBalls += ball.extras || 0;
    if (ball.extraType === 'bye') extras.byes += ball.extras || 0;
    if (ball.extraType === 'leg_bye') extras.legByes += ball.extras || 0;

    if (ball.extraType !== 'bye' && ball.extraType !== 'leg_bye' && ball.extraType !== 'wide') {
      if (ball.runs === 4) fours += 1;
      if (ball.runs === 6) sixes += 1;
    }

    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    if (ball.extraType === 'none' || ball.extraType === 'no_ball') {
      batter.runs += ball.runs;
      if (ball.runs === 4) batter.fours += 1;
      if (ball.runs === 6) batter.sixes += 1;
    }
    if (ball.wickets > 0) {
      batter.out = true;
      batter.dismissal = ball.wicketKind ? `${ball.wicketKind} b ${ball.bowler}` : `b ${ball.bowler}`;
    }

    const bowler = ensureBowler(ball.bowler);
    if (legal) bowler.legalBalls += 1;
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'no_ball') bowler.noBalls += 1;
    // Byes & leg-byes are not charged against the bowler
    if (ball.extraType !== 'bye' && ball.extraType !== 'leg_bye') {
      bowler.runs += ballRuns;
    }
    if (ball.wickets > 0 && ball.wicketKind !== 'run out') {
      bowler.wickets += 1;
    }

    let overEntry = overMap.get(ball.over);
    if (!overEntry) {
      overEntry = {
        innings,
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        balls: [],
        bowler: ball.bowler,
      };
      overMap.set(ball.over, overEntry);
    }
    overEntry.runs += ballRuns;
    if (ball.wickets > 0) overEntry.wickets += 1;
    if (legal) overEntry.legalBalls += 1;
    overEntry.balls.push(formatBallLabel(ball));
    if (overEntry.legalBalls >= 6) overEntry.completed = true;
  }

  const batters = Array.from(batterMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
  }));

  const bowlers = Array.from(bowlerMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: calculateRunRate(bw.runs, bw.legalBalls),
  }));

  let topScorer: InningsScoreboard['topScorer'] = null;
  for (const b of batters) {
    if (!topScorer || b.runs > topScorer.runs || (b.runs === topScorer.runs && b.balls < topScorer.balls)) {
      topScorer = { name: b.name, runs: b.runs, balls: b.balls };
    }
  }

  const overSummaries = Array.from(overMap.values()).sort((a, b) => a.over - b.over);

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    fours,
    sixes,
    extras,
    batters,
    bowlers,
    topScorer,
    overSummaries,
  };
}

export function buildScoreboardSnapshot(match: MatchRecord, roundBalls: BallRecord[]): ScoreboardSnapshot {
  const sorted = [...roundBalls].sort((a, b) => a.seq - b.seq);
  const inn1Balls = sorted.filter((b) => b.innings === 1);
  const inn2Balls = sorted.filter((b) => b.innings === 2);

  const innings1 =
    inn1Balls.length > 0 || match.currentInnings === 1
      ? calculateInningsScoreboard(1, match.teamA, match.teamB, inn1Balls)
      : null;

  const innings2 =
    inn2Balls.length > 0 || match.currentInnings === 2
      ? calculateInningsScoreboard(2, match.teamB, match.teamA, inn2Balls)
      : null;

  const active = match.currentInnings === 2 ? innings2! : innings1!;
  const activeBalls = match.currentInnings === 2 ? inn2Balls : inn1Balls;
  const lastBall = activeBalls[activeBalls.length - 1] ?? null;
  const lastOverallBall = sorted[sorted.length - 1] ?? null;

  const currentOverNumber = Math.floor(active.legalBalls / 6) + 1;
  // An over is locked for prediction as soon as ANY delivery of that over has been bowled
  const highestStartedOver = activeBalls.reduce((max, b) => Math.max(max, b.over), 0);
  const nextPredictableOver = Math.min(match.totalOvers, Math.max(currentOverNumber, highestStartedOver + 1));

  const totalBallsLimit = match.totalOvers * 6;
  const ballsRemaining = match.currentInnings === 2 ? Math.max(0, totalBallsLimit - active.legalBalls) : null;
  const target = match.currentInnings === 2 && innings1 ? innings1.runs + 1 : match.target;
  const runsNeeded = target !== null && match.currentInnings === 2 ? Math.max(0, target - active.runs) : null;
  const requiredRunRate =
    runsNeeded !== null && ballsRemaining !== null && ballsRemaining > 0
      ? calculateRunRate(runsNeeded, ballsRemaining)
      : null;

  const recentBalls = activeBalls.slice(-12).map((b) => ({
    seq: b.seq,
    label: formatBallLabel(b),
    overLabel: `${b.over - 1}.${b.ball}`,
    runs: b.runs,
    extras: b.extras,
    wickets: b.wickets,
    extraType: b.extraType,
    deliveryType: b.deliveryType,
  }));

  const strikerName = lastBall?.batter ?? (match.currentInnings === 1 ? match.rosterA[0] : match.rosterB[0]);
  const nonStrikerName = lastBall?.nonStriker ?? (match.currentInnings === 1 ? match.rosterA[1] : match.rosterB[1]);
  const bowlerName = lastBall?.bowler ?? (match.currentInnings === 1 ? match.bowlersB[0] : match.bowlersA[0]);

  const striker = active.batters.find((b) => b.name === strikerName) ?? {
    name: strikerName,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
    out: false,
    dismissal: null,
  };
  const nonStriker = active.batters.find((b) => b.name === nonStrikerName) ?? {
    name: nonStrikerName,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    strikeRate: 0,
    out: false,
    dismissal: null,
  };
  const currentBowler = active.bowlers.find((bw) => bw.name === bowlerName) ?? {
    name: bowlerName,
    legalBalls: 0,
    overs: '0.0',
    runs: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
    economy: 0,
  };

  return {
    matchId: match.matchId,
    round: match.currentRound,
    currentInnings: match.currentInnings,
    battingTeam: active.battingTeam,
    bowlingTeam: active.bowlingTeam,
    totalRuns: active.runs,
    totalWickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    currentOverNumber: Math.min(match.totalOvers, currentOverNumber),
    nextPredictableOver,
    runRate: active.runRate,
    requiredRunRate,
    target,
    runsNeeded,
    ballsRemaining,
    fours: active.fours,
    sixes: active.sixes,
    extras: active.extras,
    recentBalls,
    striker,
    nonStriker,
    currentBowler,
    innings1,
    innings2,
    lastSeq: lastOverallBall?.seq ?? 0,
    status: match.status,
    resultText: match.resultText,
  };
}
