import { GoogleGenAI } from '@google/genai';
import type {
  BallRecord,
  InningsScoreboard,
  MatchRecord,
  ScoreboardSnapshot,
} from './types.ts';
import { formatBallLabel, getBallTotalRuns } from './scoring.ts';

const GEMINI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

function getAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();

  if (!key || key === 'MY_GEMINI_API_KEY') return null;

  if (!cachedClient || cachedKey !== key) {
    cachedKey = key;
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }

  return cachedClient;
}

// Each feature has its own timeout cooldown.
type GeminiFeature =
  | 'commentary'
  | 'moderation'
  | 'ask'
  | 'summary';

let globalGeminiCooldownUntil = 0;

const featureCooldowns: Record<GeminiFeature, number> = {
  commentary: 0,
  moderation: 0,
  ask: 0,
  summary: 0,
};

const consecutiveTimeouts: Record<GeminiFeature, number> = {
  commentary: 0,
  moderation: 0,
  ask: 0,
  summary: 0,
};

export function isGeminiConfigured(): boolean {
  return Boolean(getAiClient());
}

// General status: checks configuration and global API cooldown.
export function isGeminiAvailable(): boolean {
  return (
    Boolean(getAiClient()) &&
    Date.now() >= globalGeminiCooldownUntil
  );
}

export function getGeminiStatus() {
  const configured = Boolean(getAiClient());
  const coolingDown = Date.now() < globalGeminiCooldownUntil;

  return {
    configured,
    available: configured && !coolingDown,
    coolingDown,
  };
}

// Checks availability for one specific feature.
function isGeminiFeatureAvailable(feature: GeminiFeature): boolean {
  const now = Date.now();

  return (
    Boolean(getAiClient()) &&
    now >= globalGeminiCooldownUntil &&
    now >= featureCooldowns[feature]
  );
}

function recordGeminiSuccess(feature: GeminiFeature) {
  consecutiveTimeouts[feature] = 0;
  featureCooldowns[feature] = 0;
}

function recordGeminiError(
  err: any,
  feature: GeminiFeature
) {
  const msg = String(err?.message ?? err ?? '');

  const status = Number(
    err?.status ??
    err?.response?.status ??
    err?.code
  );

  // Quota/rate-limit errors affect the whole Gemini project.
  if (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('Rate limit') ||
    msg.includes('RESOURCE_EXHAUSTED')
  ) {
    globalGeminiCooldownUntil = Date.now() + 10 * 60 * 1000;

    for (const key of Object.keys(consecutiveTimeouts) as GeminiFeature[]) {
      consecutiveTimeouts[key] = 0;
    }

    console.warn(
      '[Gemini] Global cooldown: API rate limit or quota reached.'
    );

    return;
  }

  // Invalid credentials affect every Gemini feature.
  if (
    status === 403 ||
    status === 401 ||
    msg.includes('API_KEY_INVALID')
  ) {
    globalGeminiCooldownUntil = Date.now() + 5 * 60 * 1000;

    for (const key of Object.keys(consecutiveTimeouts) as GeminiFeature[]) {
      consecutiveTimeouts[key] = 0;
    }

    console.warn(
      '[Gemini] Global cooldown: API key or permission error.'
    );

    return;
  }

  // Timeouts affect only the feature that experienced them.
  if (msg.toLowerCase().includes('timed out')) {
    consecutiveTimeouts[feature] += 1;

    if (consecutiveTimeouts[feature] >= 2) {
      featureCooldowns[feature] = Date.now() + 2 * 60 * 1000;
      consecutiveTimeouts[feature] = 0;

      console.warn(
        `[Gemini ${feature}] Feature cooldown started for 2 minutes after repeated timeouts.`
      );
    }
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Gemini request timed out after ${ms}ms`)),
      ms
    );

    timer.unref?.();

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Deterministic cricket commentary fallback used when Gemini is unavailable.
 */
export function buildRuleBasedCommentary(
  ball: Omit<BallRecord, 'commentary' | 'seq' | 'id'>
): string {
  const overLabel = `${ball.over - 1}.${ball.ball}`;

  if (ball.wickets > 0) {
    const kind = ball.wicketKind || 'out';

    return `${overLabel} ${ball.bowler} to ${ball.batter}: WICKET! ${ball.batter} is ${kind} — a crucial breakthrough.`;
  }

  if (ball.extraType === 'wide') {
    const extraRun = Math.max(0, ball.extras - 1);

    return extraRun > 0
      ? `${overLabel} ${ball.bowler} drifts wide and ${ball.extras} extra runs are added to the total.`
      : `${overLabel} ${ball.bowler} strays down the leg side, signalled wide for 1 extra run.`;
  }

  if (ball.extraType === 'no_ball') {
    return ball.runs > 0
      ? `${overLabel} ${ball.bowler} oversteps! No ball, plus ${ball.runs} run${ball.runs === 1 ? '' : 's'} scored by ${ball.batter}.`
      : `${overLabel} ${ball.bowler} oversteps — no ball called, 1 extra added.`;
  }

  if (
    ball.extraType === 'bye' ||
    ball.extraType === 'leg_bye'
  ) {
    const label =
      ball.extraType === 'bye' ? 'byes' : 'leg byes';

    return `${overLabel} ${ball.bowler} to ${ball.batter}: ${ball.extras} ${label} taken quickly.`;
  }

  if (ball.runs === 6) {
    return `${overLabel} ${ball.bowler} to ${ball.batter}: SIX! Launched high over the rope for maximum runs.`;
  }

  if (ball.runs === 4) {
    return `${overLabel} ${ball.bowler} to ${ball.batter}: FOUR! Crisp stroke races through the gap to the boundary.`;
  }

  if (ball.runs === 0) {
    return `${overLabel} ${ball.bowler} to ${ball.batter}: Dot ball, well played with no run taken.`;
  }

  return `${overLabel} ${ball.bowler} to ${ball.batter}: ${ball.runs} run${ball.runs === 1 ? '' : 's'} worked into the outfield.`;
}

/**
 * Generates one concise, grounded AI commentary line asynchronously.
 */
export async function generateBallCommentary(
  match: MatchRecord,
  ball: BallRecord,
  scoreboard: ScoreboardSnapshot
): Promise<{ commentary: string; aiGenerated: boolean }> {
  const fallback = buildRuleBasedCommentary(ball);

  if (!isGeminiFeatureAvailable('commentary')) {
    return {
      commentary: fallback,
      aiGenerated: false,
    };
  }

  const ai = getAiClient()!;

  const totalBallRuns = getBallTotalRuns(ball);

  const prompt = [
    `Match: ${match.teamA} vs ${match.teamB} (${match.format})`,
    `Innings: ${ball.innings}, Batting: ${scoreboard.battingTeam}, Score now: ${scoreboard.totalRuns}/${scoreboard.totalWickets} in ${scoreboard.overs} overs (RR ${scoreboard.runRate})`,
    `Delivery ${ball.over - 1}.${ball.ball}: Bowler ${ball.bowler} to Batter ${ball.batter}`,
    `Outcome code: ${formatBallLabel(ball)} | Batter runs: ${ball.runs} | Extras: ${ball.extras} (${ball.extraType}) | Total runs on delivery: ${totalBallRuns} | Wicket: ${ball.wickets > 0 ? ball.wicketKind || 'yes' : 'no'}`,
    'Write EXACTLY ONE energetic cricket commentary sentence describing only this delivery. Do not invent any career stats, stadium crowd incidents, or events not in the data above.',
  ].join('\n');

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction:
          'You are a concise live cricket broadcaster. Write one vivid, factual commentary sentence grounded strictly in the provided delivery data. Maximum 26 words. No hashtags or emojis.',
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
      }),
      6000
    );

    const text = interaction.output_text
      ?.trim()
      .replace(/\s+/g, ' ');

    if (text && text.length >= 12 && text.length <= 260) {
      recordGeminiSuccess('commentary');

      return {
        commentary: text,
        aiGenerated: true,
      };
    }

    return {
      commentary: fallback,
      aiGenerated: false,
    };
  } catch (err: any) {
    recordGeminiError(err, 'commentary');

    console.warn(
      '[Gemini Commentary] Falling back to rule-based line:',
      err?.message ?? err
    );

    return {
      commentary: fallback,
      aiGenerated: false,
    };
  }
}

const BLOCKED_TERMS = [
  'idiot',
  'stupid',
  'moron',
  'bastard',
  'asshole',
  'bitch',
  'fuck',
  'shit',
  'kill yourself',
  'die',
  'slur',
  'scam link',
  'free crypto',
  'buy followers',
  'hate speech',
];

export interface ModerationResult {
  allowed: boolean;
  reason: string;
  category:
    | 'clean'
    | 'abuse'
    | 'harassment'
    | 'spam'
    | 'profanity';
  source: 'gemini' | 'fallback';
}

function localModerationFallback(
  text: string
): ModerationResult {
  const lower = text.toLowerCase();

  if (
    /(https?:\/\/\S+){2,}/i.test(text) ||
    /(.)\1{9,}/.test(text)
  ) {
    return {
      allowed: false,
      reason: 'Message blocked due to spam or repeated characters.',
      category: 'spam',
      source: 'fallback',
    };
  }

  for (const term of BLOCKED_TERMS) {
    if (lower.includes(term)) {
      return {
        allowed: false,
        reason:
          'Message blocked because it contains abusive or inappropriate language.',
        category:
          term.includes('crypto') || term.includes('scam')
            ? 'spam'
            : 'abuse',
        source: 'fallback',
      };
    }
  }

  return {
    allowed: true,
    reason: 'Clean message',
    category: 'clean',
    source: 'fallback',
  };
}

export async function moderateChatMessage(
  text: string
): Promise<ModerationResult> {
  const precheck = localModerationFallback(text);

  if (!precheck.allowed) return precheck;

  if (!isGeminiFeatureAvailable('moderation')) {
    return precheck;
  }

  const ai = getAiClient()!;

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: `Moderate this live cricket fan chat message for abusive content, hate speech, harassment, threats, explicit profanity, or spam:\n"${text}"`,
        system_instruction:
          'You are a strict live sports chat moderator. Passionate cricket banter like "What a shot!" or "Terrible bowling!" is allowed. Block insults directed at users/players, profanity, slurs, harassment, threats, and spam links. Respond only with JSON.',
        generation_config: {
          thinking_level: 'minimal',
        },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              allowed: { type: 'boolean' },
              category: {
                type: 'string',
                enum: [
                  'clean',
                  'abuse',
                  'harassment',
                  'spam',
                  'profanity',
                ],
              },
              reason: { type: 'string' },
            },
            required: ['allowed', 'category', 'reason'],
          },
        },
      }),
      3000
    );

    const parsed = JSON.parse(
      interaction.output_text?.trim() || '{}'
    );

    if (typeof parsed.allowed === 'boolean') {
      recordGeminiSuccess('moderation');

      return {
        allowed: parsed.allowed,
        category:
          parsed.category || (parsed.allowed ? 'clean' : 'abuse'),
        reason:
          parsed.reason ||
          (parsed.allowed
            ? 'Clean message'
            : 'Message blocked by AI moderation.'),
        source: 'gemini',
      };
    }

    return precheck;
  } catch (err: any) {
    recordGeminiError(err, 'moderation');

    console.warn(
      '[Gemini Moderation] Falling back to local rules:',
      err?.message ?? err
    );

    return precheck;
  }
}

export function buildMatchFactContext(
  match: MatchRecord,
  scoreboard: ScoreboardSnapshot,
  balls: BallRecord[]
): string {
  const lines: string[] = [];

  lines.push(`MATCH: ${match.title}`);
  lines.push(`TEAMS: ${match.teamA} vs ${match.teamB}`);
  lines.push(`VENUE: ${match.venue}`);
  lines.push(
    `FORMAT: ${match.format} (${match.totalOvers} overs per innings)`
  );
  lines.push(
    `STATUS: ${match.status}${match.resultText ? ` (${match.resultText})` : ''}`
  );
  lines.push(`CURRENT INNINGS: ${scoreboard.currentInnings}`);
  lines.push(
    `CURRENT BATTING TEAM: ${scoreboard.battingTeam} vs BOWLING TEAM: ${scoreboard.bowlingTeam}`
  );
  lines.push(
    `LIVE SCORE: ${scoreboard.totalRuns}/${scoreboard.totalWickets} in ${scoreboard.overs} overs (${scoreboard.legalBalls} legal balls)`
  );
  lines.push(`CURRENT RUN RATE: ${scoreboard.runRate}`);

  if (scoreboard.target !== null) {
    lines.push(
      `TARGET: ${scoreboard.target} | RUNS NEEDED: ${scoreboard.runsNeeded} | BALLS REMAINING: ${scoreboard.ballsRemaining} | REQUIRED RR: ${scoreboard.requiredRunRate}`
    );
  }

  const totalFours =
    (scoreboard.innings1?.fours ?? 0) +
    (scoreboard.innings2?.fours ?? 0);

  const totalSixes =
    (scoreboard.innings1?.sixes ?? 0) +
    (scoreboard.innings2?.sixes ?? 0);

  lines.push(
    `CURRENT INNINGS BOUNDARIES: ${scoreboard.fours} fours, ${scoreboard.sixes} sixes | MATCH TOTAL BOUNDARIES: ${totalFours} fours, ${totalSixes} sixes`
  );

  lines.push(
    `CURRENT INNINGS EXTRAS: ${scoreboard.extras.total} (wides: ${scoreboard.extras.wides}, no-balls: ${scoreboard.extras.noBalls}, byes: ${scoreboard.extras.byes}, leg-byes: ${scoreboard.extras.legByes})`
  );

  const appendInnings = (inn: InningsScoreboard | null) => {
    if (!inn) return;

    lines.push(`\n--- INNINGS ${inn.innings}: ${inn.battingTeam} ---`);
    lines.push(
      `Score: ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate})`
    );

    if (inn.topScorer) {
      lines.push(
        `Top Scorer: ${inn.topScorer.name} (${inn.topScorer.runs} runs off ${inn.topScorer.balls} balls)`
      );
    }

    if (inn.batters.length > 0) {
      lines.push('Batters:');

      for (const b of inn.batters) {
        lines.push(
          `  - ${b.name}: ${b.runs} (${b.balls}b), 4s:${b.fours}, 6s:${b.sixes}, SR:${b.strikeRate}, ${b.out ? `OUT (${b.dismissal})` : 'NOT OUT'}`
        );
      }
    }

    if (inn.bowlers.length > 0) {
      lines.push('Bowlers:');

      for (const bw of inn.bowlers) {
        lines.push(
          `  - ${bw.name}: ${bw.overs} overs, ${bw.runs} runs, ${bw.wickets} wkts, Econ:${bw.economy}, Wd:${bw.wides}, Nb:${bw.noBalls}`
        );
      }
    }

    if (inn.overSummaries.length > 0) {
      lines.push('Over-by-over summary:');

      for (const ov of inn.overSummaries.slice(-8)) {
        lines.push(
          `  - Over ${ov.over} (${ov.completed ? 'completed' : 'in progress'}, ${ov.bowler}): ${ov.runs} runs, ${ov.wickets} wkts [${ov.balls.join(', ')}]`
        );
      }
    }
  };

  appendInnings(scoreboard.innings1);
  appendInnings(scoreboard.innings2);

  if (balls.length > 0) {
    lines.push('\nRecent deliveries:');

    for (const b of balls.slice(-10)) {
      lines.push(
        `  - seq ${b.seq} (Inn ${b.innings}, ${b.over - 1}.${b.ball}): ${b.commentary}`
      );
    }
  } else {
    lines.push('\nNo deliveries have been bowled yet.');
  }

  return lines.join('\n');
}

function answerQuestionFallback(
  question: string,
  match: MatchRecord,
  scoreboard: ScoreboardSnapshot
): string {
  const q = question.toLowerCase();

  const activeInn =
    scoreboard.currentInnings === 2
      ? scoreboard.innings2
      : scoreboard.innings1;

  const allBatters = [
    ...(scoreboard.innings1?.batters ?? []).map((b) => ({
      ...b,
      team: match.teamA,
    })),
    ...(scoreboard.innings2?.batters ?? []).map((b) => ({
      ...b,
      team: match.teamB,
    })),
  ].sort((a, b) => b.runs - a.runs);

  const unavailableTerms = [
    'career',
    'weather',
    'forecast',
    'umpire',
    'who will win',
    'world cup',
    'ipl history',
    'salary',
    'born',
    'age',
    'ticket',
    'revenue',
    'attendance',
    'contract',
    'prize',
    'trophy',
    'sponsor',
    'net worth',
    'coach',
    'owner',
  ];

  if (unavailableTerms.some((term) => q.includes(term))) {
    return 'That information is not available in the live match feed. I can only answer questions using recorded deliveries and current match statistics.';
  }

  const knownLower = new Set(
    [
      match.teamA,
      match.teamB,
      match.venue,
      ...match.rosterA,
      ...match.rosterB,
    ]
      .join(' ')
      .toLowerCase()
      .split(/\W+/)
      .filter(Boolean)
  );

  const nameMatches =
    question.match(/\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/g) ?? [];

  const ignoredPairs = new Set([
    'Top Scorer',
    'Run Rate',
    'Power Play',
    'Match Data',
    'Ask Match',
  ]);

  const unknownPlayer = nameMatches.find((pair) => {
    if (ignoredPairs.has(pair)) return false;

    return pair
      .toLowerCase()
      .split(/\s+/)
      .every((part) => !knownLower.has(part));
  });

  if (unknownPlayer) {
    return `Information about ${unknownPlayer} is not available in the live match feed. I can only answer questions using recorded deliveries and players in this match.`;
  }

  const allBowlers = [
    ...(scoreboard.innings1?.bowlers ?? []).map((bw) => ({
      ...bw,
      team: match.teamB,
    })),
    ...(scoreboard.innings2?.bowlers ?? []).map((bw) => ({
      ...bw,
      team: match.teamA,
    })),
  ].sort((a, b) =>
    b.wickets !== a.wickets
      ? b.wickets - a.wickets
      : a.economy - b.economy
  );

  const matchedBatter = allBatters.find((b) =>
    q.includes(b.name.toLowerCase())
  );

  const matchedBowler = allBowlers.find((bw) =>
    q.includes(bw.name.toLowerCase())
  );

  if (matchedBatter || matchedBowler) {
    const parts: string[] = [];

    if (matchedBatter) {
      parts.push(
        `${matchedBatter.name} (${matchedBatter.team}) has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}, ${matchedBatter.out ? matchedBatter.dismissal || 'out' : 'not out'}).`
      );
    }

    if (matchedBowler) {
      parts.push(
        `Bowling: ${matchedBowler.name} has figures of ${matchedBowler.wickets}/${matchedBowler.runs} in ${matchedBowler.overs} overs (Econ ${matchedBowler.economy}).`
      );
    }

    return parts.join(' ');
  }

  if (
    q.includes('top scorer') ||
    q.includes('highest') ||
    q.includes('most runs') ||
    q.includes('best batter')
  ) {
    if (!allBatters.length) {
      return 'No batting statistics are available yet because no balls have been bowled.';
    }

    const top = allBatters[0];

    return `${top.name} (${top.team}) is currently the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }

  if (
    q.includes('best bowler') ||
    q.includes('most wickets') ||
    q.includes('top bowler') ||
    q.includes('leading bowler')
  ) {
    if (!allBowlers.length) {
      return 'No bowling statistics are available yet because no balls have been bowled.';
    }

    const top = allBowlers[0];

    return `${top.name} (${top.team}) leads the bowling with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`;
  }

  if (
    q.includes('target') ||
    q.includes('chase') ||
    q.includes('need') ||
    q.includes('required')
  ) {
    if (
      scoreboard.currentInnings === 2 &&
      scoreboard.target !== null
    ) {
      return `${scoreboard.battingTeam} are chasing ${scoreboard.target}. They need ${scoreboard.runsNeeded} more run${scoreboard.runsNeeded === 1 ? '' : 's'} from ${scoreboard.ballsRemaining} ball${scoreboard.ballsRemaining === 1 ? '' : 's'} (required run rate ${scoreboard.requiredRunRate?.toFixed(2) ?? '0.00'}).`;
    }

    return `The match is still in Innings 1 (${scoreboard.battingTeam} ${scoreboard.totalRuns}/${scoreboard.totalWickets} in ${scoreboard.overs} overs), so no target has been set yet.`;
  }

  if (
    q.includes('extra') ||
    q.includes('wide') ||
    q.includes('no ball') ||
    q.includes('no-ball') ||
    q.includes('bye')
  ) {
    const ex = scoreboard.extras;

    return `${scoreboard.battingTeam} have ${ex.total} extras in the current innings: ${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, and ${ex.legByes} leg-byes.`;
  }

  if (
    q.includes('crease') ||
    q.includes('striker') ||
    q.includes('batting now') ||
    q.includes('who is batting')
  ) {
    if (!scoreboard.striker) {
      return 'No batters are currently at the crease.';
    }

    const non = scoreboard.nonStriker
      ? ` and ${scoreboard.nonStriker.name} (${scoreboard.nonStriker.runs} off ${scoreboard.nonStriker.balls}b)`
      : '';

    const bwl = scoreboard.currentBowler
      ? ` Bowler: ${scoreboard.currentBowler.name} (${scoreboard.currentBowler.wickets}/${scoreboard.currentBowler.runs}).`
      : '';

    return `At the crease: ${scoreboard.striker.name} (${scoreboard.striker.runs} off ${scoreboard.striker.balls}b)${non}.${bwl}`;
  }

  if (q.includes('wicket')) {
    return `${scoreboard.battingTeam} have lost ${scoreboard.totalWickets} wicket${scoreboard.totalWickets === 1 ? '' : 's'} so far at ${scoreboard.totalRuns}/${scoreboard.totalWickets} (${scoreboard.overs} overs).`;
  }

  if (q.includes('run rate')) {
    return `The current run rate for ${scoreboard.battingTeam} is ${scoreboard.runRate} runs per over (${scoreboard.totalRuns} runs from ${scoreboard.overs} overs).`;
  }

  if (q.includes('over')) {
    const completed = (activeInn?.overSummaries ?? []).filter(
      (o) => o.completed
    );

    const prev = completed[completed.length - 1];

    if (q.includes('previous') || q.includes('last')) {
      return prev
        ? `Previous completed over (Over ${prev.over} by ${prev.bowler}): ${prev.runs} runs and ${prev.wickets} wicket${prev.wickets === 1 ? '' : 's'} (${prev.balls.join(', ')}).`
        : 'No over has been completed yet in the current innings.';
    }

    return `${completed.length} over${completed.length === 1 ? '' : 's'} completed. Current progress is ${scoreboard.overs} overs.`;
  }

  if (
    q.includes('boundar') ||
    q.includes('four') ||
    q.includes('six')
  ) {
    return `In the current innings, ${scoreboard.battingTeam} have hit ${scoreboard.fours} fours and ${scoreboard.sixes} sixes (${scoreboard.fours + scoreboard.sixes} total boundaries).`;
  }

  if (q.includes('run') || q.includes('score')) {
    return `${scoreboard.battingTeam} are currently ${scoreboard.totalRuns}/${scoreboard.totalWickets} after ${scoreboard.overs} overs at a run rate of ${scoreboard.runRate}.`;
  }

  return `Live match snapshot: ${scoreboard.battingTeam} ${scoreboard.totalRuns}/${scoreboard.totalWickets} in ${scoreboard.overs} overs (RR ${scoreboard.runRate}). Note: AI analysis is currently using live scoreboard facts directly.`;
}

export async function answerMatchQuestion(
  question: string,
  match: MatchRecord,
  scoreboard: ScoreboardSnapshot,
  roundBalls: BallRecord[]
): Promise<{
  answer: string;
  grounded: boolean;
  source: 'gemini' | 'fallback';
}> {
  const context = buildMatchFactContext(
    match,
    scoreboard,
    roundBalls
  );

  if (!isGeminiFeatureAvailable('ask')) {
    console.warn(
      '[Gemini Ask] Skipped because Ask AI is cooling down or Gemini is unavailable.'
    );

    return {
      answer: answerQuestionFallback(question, match, scoreboard),
      grounded: true,
      source: 'fallback',
    };
  }

  const ai = getAiClient()!;

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: `LIVE MATCH DATA:\n${context}\n\nUSER QUESTION: ${question}`,
        system_instruction: [
          'You are "Ask the Match", a strictly grounded cricket match analyst for Krikbuzz Live.',
          'Answer the user question using ONLY the exact facts provided in LIVE MATCH DATA.',
          'NEVER invent scores, player names, records, weather, pitch history, or future outcomes.',
          'If the requested information is not present in LIVE MATCH DATA (for example career stats, venue history, or future winner), clearly state that this information is unavailable in the live match feed.',
          'Keep answers concise (1 to 3 clear sentences) and include exact figures when available.',
        ].join(' '),
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      }),
      20000
    );

    const text = interaction.output_text?.trim();

    if (text) {
      recordGeminiSuccess('ask');

      return {
        answer: text,
        grounded: true,
        source: 'gemini',
      };
    }

    return {
      answer: answerQuestionFallback(question, match, scoreboard),
      grounded: true,
      source: 'fallback',
    };
  } catch (err: any) {
    recordGeminiError(err, 'ask');

    console.error('[Gemini Ask] ERROR DETAILS:', {
      message: err?.message,
      status: err?.status,
      code: err?.code,
      name: err?.name,
      details: err?.details,
    });

    return {
      answer: answerQuestionFallback(question, match, scoreboard),
      grounded: true,
      source: 'fallback',
    };
  }
}

export async function generateInningsSummary(
  match: MatchRecord,
  inningsBoard: InningsScoreboard
): Promise<{
  summary: string;
  highlights: string[];
  aiGenerated: boolean;
}> {
  const bestBowler = [...inningsBoard.bowlers].sort((a, b) =>
    b.wickets !== a.wickets
      ? b.wickets - a.wickets
      : a.runs - b.runs
  )[0];

  const topScorer = inningsBoard.topScorer;

  const fallbackHighlights = [
    `${inningsBoard.battingTeam} posted ${inningsBoard.runs}/${inningsBoard.wickets} in ${inningsBoard.overs} overs (run rate ${inningsBoard.runRate}).`,
    topScorer
      ? `Top batting effort: ${topScorer.name} scored ${topScorer.runs} off ${topScorer.balls} balls.`
      : 'Batters combined steadily across the innings.',
    bestBowler
      ? `Leading bowler: ${bestBowler.name} finished with ${bestBowler.wickets}/${bestBowler.runs} in ${bestBowler.overs} overs.`
      : `Boundary count reached ${inningsBoard.fours} fours and ${inningsBoard.sixes} sixes.`,
  ];

  const fallbackSummary = `${inningsBoard.battingTeam} finished innings ${inningsBoard.innings} on ${inningsBoard.runs}/${inningsBoard.wickets} after ${inningsBoard.overs} overs, hitting ${inningsBoard.fours} fours and ${inningsBoard.sixes} sixes.`;

  if (!isGeminiFeatureAvailable('summary')) {
    return {
      summary: fallbackSummary,
      highlights: fallbackHighlights,
      aiGenerated: false,
    };
  }

  const ai = getAiClient()!;

  try {
    const prompt = JSON.stringify({
      match: `${match.teamA} vs ${match.teamB}`,
      innings: inningsBoard.innings,
      battingTeam: inningsBoard.battingTeam,
      bowlingTeam: inningsBoard.bowlingTeam,
      runs: inningsBoard.runs,
      wickets: inningsBoard.wickets,
      overs: inningsBoard.overs,
      runRate: inningsBoard.runRate,
      fours: inningsBoard.fours,
      sixes: inningsBoard.sixes,
      extras: inningsBoard.extras,
      topScorer,
      batters: inningsBoard.batters.slice(0, 6),
      bowlers: inningsBoard.bowlers.slice(0, 5),
    });

    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: `Summarize this completed innings using ONLY the JSON data below:\n${prompt}`,
        system_instruction:
          'Provide a concise 1-sentence summary and EXACTLY 3 short factual highlights grounded strictly in the provided JSON. Do not invent any facts.',
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              highlights: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['summary', 'highlights'],
          },
        },
      }),
      8000
    );

    const parsed = JSON.parse(
      interaction.output_text?.trim() || '{}'
    );

    if (
      typeof parsed.summary === 'string' &&
      Array.isArray(parsed.highlights) &&
      parsed.highlights.length >= 3
    ) {
      recordGeminiSuccess('summary');

      return {
        summary: parsed.summary,
        highlights: parsed.highlights.slice(0, 3),
        aiGenerated: true,
      };
    }

    return {
      summary: fallbackSummary,
      highlights: fallbackHighlights,
      aiGenerated: false,
    };
  } catch (err: any) {
    recordGeminiError(err, 'summary');

    console.warn(
      '[Gemini Innings Summary] Falling back to factual summary:',
      err?.message ?? err
    );

    return {
      summary: fallbackSummary,
      highlights: fallbackHighlights,
      aiGenerated: false,
    };
  }
}
