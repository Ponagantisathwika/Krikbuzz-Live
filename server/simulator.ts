import { storage } from './storage.ts';
import { wsHub } from './wsHub.ts';
import { buildScoreboardSnapshot, calculateInningsScoreboard, isLegalDelivery } from './scoring.ts';
import { buildRuleBasedCommentary, generateBallCommentary, generateInningsSummary } from './gemini.ts';
import type { BallRecord, DeliveryType, ExtraType, MatchRecord } from './types.ts';

const SIM_INTERVAL_MS = 3000;
const WICKET_KINDS = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

interface OutcomeSpec {
  runs: number;
  extras: number;
  wickets: number;
  wicketKind?: string | null;
  extraType: ExtraType;
  deliveryType: DeliveryType;
  weight: number;
}

const OUTCOME_TABLE: OutcomeSpec[] = [
  { runs: 0, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 28 },
  { runs: 1, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 28 },
  { runs: 2, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 12 },
  { runs: 3, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 2 },
  { runs: 4, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 12 },
  { runs: 6, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 6 },
  { runs: 0, extras: 0, wickets: 1, extraType: 'none', deliveryType: 'legal', weight: 5 },
  { runs: 0, extras: 1, wickets: 0, extraType: 'wide', deliveryType: 'wide', weight: 3 },
  { runs: 1, extras: 1, wickets: 0, extraType: 'no_ball', deliveryType: 'no_ball', weight: 1.5 },
  { runs: 0, extras: 1, wickets: 0, extraType: 'no_ball', deliveryType: 'no_ball', weight: 1 },
  { runs: 0, extras: 1, wickets: 0, extraType: 'leg_bye', deliveryType: 'legal', weight: 1 },
  { runs: 0, extras: 2, wickets: 0, extraType: 'bye', deliveryType: 'legal', weight: 0.5 },
];

function pickWeightedOutcome(overrideOutcome?: string): OutcomeSpec {
  if (overrideOutcome === 'four') {
    return { runs: 4, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 1 };
  }
  if (overrideOutcome === 'six') {
    return { runs: 6, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 1 };
  }
  if (overrideOutcome === 'wicket') {
    return { runs: 0, extras: 0, wickets: 1, extraType: 'none', deliveryType: 'legal', weight: 1 };
  }
  if (overrideOutcome === 'wide') {
    return { runs: 0, extras: 1, wickets: 0, extraType: 'wide', deliveryType: 'wide', weight: 1 };
  }
  if (overrideOutcome === 'no_ball') {
    return { runs: 1, extras: 1, wickets: 0, extraType: 'no_ball', deliveryType: 'no_ball', weight: 1 };
  }
  if (overrideOutcome === 'dot') {
    return { runs: 0, extras: 0, wickets: 0, extraType: 'none', deliveryType: 'legal', weight: 1 };
  }
  const totalWeight = OUTCOME_TABLE.reduce((acc, o) => acc + o.weight, 0);
  let r = Math.random() * totalWeight;
  for (const item of OUTCOME_TABLE) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return OUTCOME_TABLE[0];
}

function getNextParticipants(match: MatchRecord, inningsBalls: BallRecord[]) {
  const battingRoster = match.currentInnings === 1 ? match.rosterA : match.rosterB;
  const bowlingRoster = match.currentInnings === 1 ? match.bowlersB : match.bowlersA;

  const legalCount = inningsBalls.filter((b) => isLegalDelivery(b)).length;
  const currentOverIndex = Math.floor(legalCount / 6); // 0-indexed
  const bowler = bowlingRoster[currentOverIndex % bowlingRoster.length];

  if (inningsBalls.length === 0) {
    return {
      striker: battingRoster[0],
      nonStriker: battingRoster[1],
      bowler,
      over: 1,
      ballInOver: 0,
      legalInOver: 0,
      wicketsFallen: 0,
    };
  }

  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextBatterIdx = 2;
  let wicketsFallen = 0;
  let prevLegalCount = 0;

  for (const b of inningsBalls) {
    const legal = isLegalDelivery(b);
    if (b.wickets > 0) {
      wicketsFallen += 1;
      if (nextBatterIdx < battingRoster.length) {
        strikerIdx = nextBatterIdx;
        nextBatterIdx += 1;
      }
    } else {
      const runsForRotation = b.extraType === 'wide' ? Math.max(0, b.extras - 1) : b.extraType === 'bye' || b.extraType === 'leg_bye' ? b.extras : b.runs;
      if (runsForRotation % 2 === 1) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }
    if (legal) {
      prevLegalCount += 1;
      if (prevLegalCount % 6 === 0) {
        // Rotate strike at end of over
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }
  }

  const legalInOver = legalCount % 6;
  const over = currentOverIndex + 1;

  return {
    striker: battingRoster[strikerIdx] ?? battingRoster[0],
    nonStriker: battingRoster[nonStrikerIdx] ?? battingRoster[1],
    bowler,
    over,
    ballInOver: legalInOver,
    legalInOver,
    wicketsFallen,
  };
}

class MatchSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private generating = false;
  private pauseUntilMs = 0;
  private intervalMs = SIM_INTERVAL_MS;
  private totalSimulated = 0;

  start(intervalMs = SIM_INTERVAL_MS) {
    if (this.timer) return;
    this.intervalMs = intervalMs;
    this.running = true;
    console.log(`[Simulator] Automatic live demo match simulator started (every ${intervalMs}ms)`);
    this.timer = setInterval(() => {
      if (!this.running) return;
      if (Date.now() < this.pauseUntilMs) return;
      void this.step('demo').catch((err) => {
        console.error('[Simulator] Error generating delivery:', err?.message ?? err);
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  setPaused(paused: boolean) {
    this.running = !paused;
  }

  getStatus() {
    return {
      running: this.running,
      intervalMs: this.intervalMs,
      totalSimulated: this.totalSimulated,
      coolingDown: Date.now() < this.pauseUntilMs,
    };
  }

  async step(matchId = 'demo', options?: { outcome?: string; forceReset?: boolean }): Promise<{
    ball: BallRecord;
    scoreboard: ReturnType<typeof buildScoreboardSnapshot>;
  } | null> {
    if (this.generating) return null;
    this.generating = true;

    try {
      let match = await storage.getMatch(matchId);
      if (!match) {
        if (matchId === 'demo') {
          match = await storage.ensureDemoMatch();
        } else {
          return null;
        }
      }

      if (options?.forceReset) {
        match = (await storage.updateMatch(matchId, {
          status: 'live',
          currentInnings: 1,
          currentRound: match.currentRound + 1,
          battingTeam: match.teamA,
          bowlingTeam: match.teamB,
          target: null,
          resultText: null,
        }))!;
      }

      // If previous round completed or is on innings break, advance automatically so demo stays live
      if (match.status === 'innings_break') {
        const roundBalls = await storage.getBallsForRound(matchId, match.currentRound);
        const inn1Board = calculateInningsScoreboard(
          1,
          match.teamA,
          match.teamB,
          roundBalls.filter((b) => b.innings === 1)
        );
        match = (await storage.updateMatch(matchId, {
          status: 'live',
          currentInnings: 2,
          battingTeam: match.teamB,
          bowlingTeam: match.teamA,
          target: inn1Board.runs + 1,
        }))!;
      } else if (match.status === 'completed') {
        // Keep demo match always live by rolling into the next match round seamlessly
        match = (await storage.updateMatch(matchId, {
          status: 'live',
          currentInnings: 1,
          currentRound: match.currentRound + 1,
          battingTeam: match.teamA,
          bowlingTeam: match.teamB,
          target: null,
          resultText: null,
        }))!;
      }

      const activeMatch: MatchRecord = match;
      const roundBalls = await storage.getBallsForRound(matchId, activeMatch.currentRound);
      const inningsBalls = roundBalls.filter((b) => b.innings === activeMatch.currentInnings);
      const state = getNextParticipants(activeMatch, inningsBalls);

      const outcome = pickWeightedOutcome(options?.outcome);
      const legal = isLegalDelivery(outcome);
      const ballNumber = legal ? state.legalInOver + 1 : Math.max(1, state.legalInOver);
      const wicketKind = outcome.wickets > 0 ? WICKET_KINDS[Math.floor(Math.random() * WICKET_KINDS.length)] : null;

      const draftBall: Omit<BallRecord, 'seq' | 'id' | 'matchId'> = {
        round: activeMatch.currentRound,
        innings: activeMatch.currentInnings,
        over: state.over,
        ball: ballNumber,
        runs: outcome.runs,
        wickets: outcome.wickets,
        wicketKind,
        extras: outcome.extras,
        extraType: outcome.extraType,
        deliveryType: outcome.deliveryType,
        batter: state.striker,
        nonStriker: state.nonStriker,
        bowler: state.bowler,
        commentary: '',
        aiGenerated: false,
        timestamp: new Date().toISOString(),
      };
      draftBall.commentary = buildRuleBasedCommentary({ ...draftBall, matchId });

      // 1. Persist ball BEFORE broadcasting
      const savedBall = await storage.appendBall(matchId, draftBall);
      this.totalSimulated += 1;

      const updatedRoundBalls = [...roundBalls, savedBall];
      const updatedInningsBalls = updatedRoundBalls.filter((b) => b.innings === activeMatch.currentInnings);
      match = activeMatch;

      // 2. Check if an over just completed -> idempotently settle predictions
      const overBalls = updatedInningsBalls.filter((b) => b.over === savedBall.over);
      const overLegalCount = overBalls.filter((b) => isLegalDelivery(b)).length;
      const totalOverRuns = overBalls.reduce((sum, b) => sum + b.runs + b.extras, 0);

      if (overLegalCount >= 6) {
        const settledCount = await storage.settleOverPredictions(
          matchId,
          match.currentRound,
          match.currentInnings,
          savedBall.over,
          totalOverRuns
        );
        if (settledCount > 0) {
          const lb = await storage.getLeaderboard(matchId);
          await wsHub.publishLeaderboard(matchId, lb);
        }
      }

      // 3. Check innings / match completion
      const innBoard = calculateInningsScoreboard(
        match.currentInnings,
        match.battingTeam,
        match.bowlingTeam,
        updatedInningsBalls
      );
      const totalBallsLimit = match.totalOvers * 6;
      const inningsFinished = innBoard.wickets >= 10 || innBoard.legalBalls >= totalBallsLimit;
      const targetChased =
        match.currentInnings === 2 && match.target !== null && innBoard.runs >= match.target;

      if (match.currentInnings === 1 && inningsFinished) {
        // Settle any pending predictions for the final partial over too
        await storage.settleOverPredictions(matchId, match.currentRound, 1, savedBall.over, totalOverRuns);
        match = (await storage.updateMatch(matchId, {
          status: 'innings_break',
          target: innBoard.runs + 1,
        }))!;
        this.pauseUntilMs = Date.now() + 9000;
        // Generate G2 AI Innings Summary asynchronously
        void this.createSummaryAsync(match, innBoard);
      } else if (match.currentInnings === 2 && (targetChased || inningsFinished)) {
        await storage.settleOverPredictions(matchId, match.currentRound, 2, savedBall.over, totalOverRuns);
        const inn1Board = calculateInningsScoreboard(
          1,
          match.teamA,
          match.teamB,
          updatedRoundBalls.filter((b) => b.innings === 1)
        );
        let resultText = 'Match tied';
        if (targetChased) {
          resultText = `${match.teamB} won by ${10 - innBoard.wickets} wicket${10 - innBoard.wickets === 1 ? '' : 's'}`;
        } else if (inn1Board.runs > innBoard.runs) {
          resultText = `${match.teamA} won by ${inn1Board.runs - innBoard.runs} run${inn1Board.runs - innBoard.runs === 1 ? '' : 's'}`;
        }
        match = (await storage.updateMatch(matchId, {
          status: 'completed',
          resultText,
        }))!;
        this.pauseUntilMs = Date.now() + 12000;
        void this.createSummaryAsync(match, innBoard);
      }

      // 4. Broadcast ball + freshly computed scoreboard immediately (NEVER blocked by AI)
      const scoreboard = buildScoreboardSnapshot(match, updatedRoundBalls);
      await wsHub.publishBall(matchId, savedBall, scoreboard);

      // 5. Generate Gemini AI commentary asynchronously and emit commentary_update
      void this.enrichCommentaryAsync(match, savedBall, scoreboard);

      return { ball: savedBall, scoreboard };
    } finally {
      this.generating = false;
    }
  }

  private async enrichCommentaryAsync(
    match: MatchRecord,
    ball: BallRecord,
    scoreboard: ReturnType<typeof buildScoreboardSnapshot>
  ) {
    // Protect API quota: only invoke AI commentary when fans are actively watching
    // and prioritize wickets, boundaries, or every 4th delivery.
    const hasWatchers = wsHub.getClientCount(match.matchId) > 0;
    const isNotable = ball.wickets > 0 || ball.runs >= 4 || ball.seq % 4 === 0;
    if (!hasWatchers || !isNotable) return;

    try {
      const result = await generateBallCommentary(match, ball, scoreboard);
      if (result.aiGenerated) {
        await storage.updateBallCommentary(match.matchId, ball.seq, result.commentary, true);
        await wsHub.publishCommentaryUpdate(match.matchId, ball.seq, result.commentary, true);
      }
    } catch {
      // Never crash or disturb live stream
    }
  }

  private async createSummaryAsync(
    match: MatchRecord,
    innBoard: ReturnType<typeof calculateInningsScoreboard>
  ) {
    try {
      const generated = await generateInningsSummary(match, innBoard);
      const saved = await storage.saveInningsSummary({
        matchId: match.matchId,
        round: match.currentRound,
        innings: innBoard.innings,
        battingTeam: innBoard.battingTeam,
        bowlingTeam: innBoard.bowlingTeam,
        score: `${innBoard.runs}/${innBoard.wickets}`,
        overs: innBoard.overs,
        runRate: innBoard.runRate.toFixed(2),
        summary: generated.summary,
        highlights: generated.highlights,
        aiGenerated: generated.aiGenerated,
        createdAt: new Date().toISOString(),
      });
      await wsHub.publishInningsSummary(match.matchId, saved);
    } catch (err) {
      console.warn('[Simulator] Failed to generate innings summary:', err);
    }
  }
}

export const simulator = new MatchSimulator();
