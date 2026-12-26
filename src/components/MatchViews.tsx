import { useMemo, useState } from 'react';
import { ArrowRight, RefreshCw, Search, Sparkles, Trophy } from 'lucide-react';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  PredictionRecord,
  ScreenId,
  PollSummary,
  PublicUser,
} from '../types';
import type { WsStatus } from '../hooks/useMatchSocket';
import {
  apiRequest,
  ApiError,
  formatBallBadgeClass,
  formatBallBadgeLabel,
  formatRelativeTime,
} from '../lib/api';


interface LiveDashboardProps {
  match: MatchInfo | null;
  balls: BallRecord[];
  leaderboard: LeaderboardEntry[];
  chatMessages: ChatMessage[];
  summaries: InningsSummary[];
  myPredictions: PredictionRecord[];
  wsStatus: WsStatus;
  lastSeq: number;
  replayCount: number;
  connectedClients: number;
  poll: PollSummary | null;
  user: PublicUser | null;
  onPollUpdated: (poll: PollSummary) => void;
  onReconnect: () => void;
  onNavigate: (screen: ScreenId) => void;
}

export function LiveDashboardView({
  match,
  balls,
  leaderboard,
  chatMessages,
  summaries,
  myPredictions,
  wsStatus,
  lastSeq,
  replayCount,
  connectedClients,
  poll,
  user,
  onPollUpdated,
  onReconnect,
  onNavigate,
}: LiveDashboardProps) {
  const sb = match?.scoreboard;
  const activeInn = sb ? (sb.currentInnings === 2 ? sb.innings2 : sb.innings1) : null;
  const [scorecardTab, setScorecardTab] = useState<'inn1' | 'inn2' | 'overs'>('inn1');
  const [pollBusy, setPollBusy] = useState(false);
const [pollError, setPollError] = useState<string | null>(null);

const handleVote = async (optionId: string) => {
  if (!user) {
    onNavigate('login');
    return;
  }

  setPollBusy(true);
  setPollError(null);

  try {
    const res = await apiRequest<{ poll: PollSummary }>('/api/matches/demo/poll/vote', {
      method: 'POST',
      body: { option: optionId },
    });

    onPollUpdated(res.poll);
  } catch (err) {
    setPollError(err instanceof ApiError ? err.message : 'Unable to record your vote.');
  } finally {
    setPollBusy(false);
  }
};
  const latestBalls = useMemo(() => [...balls].sort((a, b) => b.seq - a.seq).slice(0, 6), [balls]);
  const nextOverPick = myPredictions.find(
    (p) => sb && p.round === sb.round && p.innings === sb.currentInnings && p.over === sb.nextPredictableOver
  );
  const selectedScorecardInn =
    scorecardTab === 'inn2' ? sb?.innings2 ?? null : scorecardTab === 'inn1' ? sb?.innings1 ?? null : activeInn;

  if (!match || !sb) {
    return (
      <div className="space-y-4">
        <div className="h-48 animate-pulse rounded-xl bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="h-64 animate-pulse rounded-xl bg-slate-200 lg:col-span-2" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Main Dark Navy Scoreboard Banner */}
      <section className="overflow-hidden rounded-xl bg-[#0B1221] text-white shadow-sm">
        <div className="p-6 lg:p-7">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="text-sm text-slate-300">
              <span className="font-semibold text-white">{match.title}</span>
              <span className="mx-2 text-slate-500">·</span>
              <span>{match.venue}</span>
              <span className="mx-2 text-slate-500">·</span>
              <span>{match.format}</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                <span className="inline-block h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                {match.status === 'completed' ? 'DEMO COMPLETED' : match.status === 'innings_break' ? 'DEMO BREAK' : 'DEMO SIMULATION'}
              </span>
              <span className="text-slate-300">
                WebSocket: <strong className={wsStatus === 'live' ? 'text-[#4ADE80]' : 'text-amber-400'}>{wsStatus}</strong>
              </span>
              <span className="font-mono text-slate-300 tabular-nums">{connectedClients} watching</span>
              <button
                onClick={onReconnect}
                title="Test WebSocket reconnection and missed-ball replay"
                className="inline-flex items-center gap-1 rounded-md border border-white/20 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reconnect
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 items-end">
            <div className="lg:col-span-7">
              <div className="text-sm font-medium text-[#4ADE80]">
                Innings {sb.currentInnings} of 2 · {sb.battingTeam} batting
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-4">
                <h1 className="font-display text-6xl font-bold leading-none tracking-tight text-white tabular-nums">
                  {sb.totalRuns}/{sb.totalWickets}
                </h1>
                <span className="font-mono text-2xl text-slate-300 tabular-nums">({sb.overs} ov)</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-slate-300">
                <span>
                  CRR <strong className="font-mono text-white tabular-nums">{sb.runRate.toFixed(2)}</strong>
                </span>
                <span>
                  Legal balls <strong className="font-mono text-white tabular-nums">{sb.legalBalls}</strong>
                </span>
                <span>
                  Extras <strong className="font-mono text-white tabular-nums">{sb.extras.total}</strong>
                </span>
                <span>
                  4s / 6s{' '}
                  <strong className="font-mono text-white tabular-nums">
                    {sb.fours} / {sb.sixes}
                  </strong>
                </span>
                {sb.target !== null && (
                  <span>
                    Target <strong className="font-mono text-white tabular-nums">{sb.target}</strong>
                    {sb.runsNeeded !== null && sb.ballsRemaining !== null && (
                      <>
                        {' '}
                        · Need <strong className="font-mono text-[#4ADE80] tabular-nums">{sb.runsNeeded}</strong> off{' '}
                        <strong className="font-mono text-white tabular-nums">{sb.ballsRemaining}</strong>b (RRR{' '}
                        <strong className="font-mono text-white tabular-nums">
                          {sb.requiredRunRate?.toFixed(2) ?? '—'}
                        </strong>
                        )
                      </>
                    )}
                  </span>
                )}
              </div>
              {sb.resultText && (
                <p className="mt-3 text-sm font-semibold text-[#4ADE80]">{sb.resultText} · Next match starting shortly.</p>
              )}
            </div>

            <div className="lg:col-span-5 flex flex-col items-start lg:items-end justify-end gap-3">
              {sb.innings1 && sb.currentInnings === 2 && (
                <div className="text-sm text-slate-300 font-mono tabular-nums">
                  {match.teamAShort}: {sb.innings1.runs}/{sb.innings1.wickets} ({sb.innings1.overs})
                </div>
              )}
              <div className="text-xs text-slate-400">
                Sequence #{lastSeq}
                {replayCount > 0 ? ` · Replayed ${replayCount} missed` : ''}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => onNavigate('ask')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#16A34A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15803D] transition-colors cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Ask the Match AI
                </button>
                <button
                  onClick={() => onNavigate('predictions')}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Predict Over {sb.nextPredictableOver}
                </button>
              </div>
            </div>
          </div>

          {/* Recent Balls Timeline */}
          <div className="mt-6 border-t border-white/10 pt-4">
            <div className="mb-2 text-xs font-medium text-slate-400">Recent deliveries (oldest to latest)</div>
            <div className="flex flex-wrap gap-2">
              {sb.recentBalls.map((b) => (
                <div key={b.seq} className="flex flex-col items-center gap-1">
                  <span
                    className={`inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 font-mono text-xs font-bold tabular-nums ${formatBallBadgeClass(b.label)}`}
                  >
                    {b.label}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">{b.overLabel}</span>
                </div>
              ))}
              {sb.recentBalls.length === 0 && (
                <span className="text-sm text-slate-400">Waiting for opening delivery...</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* AI Innings Summary (G2) when available */}
      {summaries.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-[#0F172A]">
              Innings Summary · {summaries[0].battingTeam} ({summaries[0].score} in {summaries[0].overs} ov)
            </h2>
            <span className="text-xs text-slate-500">
              {summaries[0].aiGenerated ? 'Gemini AI Summary' : 'Factual Summary'}
            </span>
          </div>
          <p className="mt-2 text-sm text-slate-700">{summaries[0].summary}</p>
          <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {summaries[0].highlights.map((h, i) => (
              <li key={i} className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
                <strong className="font-mono text-[#15803D] mr-1.5">0{i + 1}.</strong>
                {h}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Main 2-column content grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Live Crease Stats + Latest Commentary */}
        <div className="space-y-6 lg:col-span-8">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A]">At the Crease</h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Extras: {sb.extras.total} (wd {sb.extras.wides}, nb {sb.extras.noBalls}, b {sb.extras.byes}, lb {sb.extras.legByes})
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-6 py-2.5">Batter</th>
                    <th className="px-4 py-2.5 text-right">R</th>
                    <th className="px-4 py-2.5 text-right">B</th>
                    <th className="px-4 py-2.5 text-right">4s</th>
                    <th className="px-4 py-2.5 text-right">6s</th>
                    <th className="px-6 py-2.5 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[sb.striker, sb.nonStriker].filter(Boolean).map((batter, idx) => (
                    <tr key={batter!.name}>
                      <td className="px-6 py-3 font-medium text-slate-900">
                        {batter!.name}
                        {idx === 0 && <span className="ml-1.5 text-xs font-semibold text-[#15803D]">(on strike)</span>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">{batter!.runs}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums">{batter!.balls}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums">{batter!.fours}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums">{batter!.sixes}</td>
                      <td className="px-6 py-3 text-right font-mono text-slate-600 tabular-nums">{batter!.strikeRate.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sb.currentBowler && (
              <div className="border-t border-slate-200 bg-slate-50 px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                <div>
                  <span className="font-semibold text-slate-900">Bowling: {sb.currentBowler.name}</span>
                </div>
                <div className="font-mono tabular-nums flex items-center gap-4">
                  <span>O {sb.currentBowler.overs}</span>
                  <span>R {sb.currentBowler.runs}</span>
                  <span>W {sb.currentBowler.wickets}</span>
                  <span>Econ {sb.currentBowler.economy.toFixed(2)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Ball-by-Ball Preview */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-[#0F172A]">Live Ball-by-Ball Commentary</h2>
              <button
                onClick={() => onNavigate('commentary')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline cursor-pointer"
              >
                Full feed
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {latestBalls.map((ball) => {
                const label = formatBallBadgeLabel(ball);
                return (
                  <div key={ball.seq} className="flex items-start gap-4 px-6 py-3.5">
                    <div className="w-14 shrink-0 pt-0.5 text-center">
                      <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                        {ball.over - 1}.{ball.ball}
                      </div>
                      <span
                        className={`mt-1 inline-flex h-6 min-w-7 items-center justify-center rounded px-1.5 font-mono text-[11px] font-bold ${formatBallBadgeClass(label)}`}
                      >
                        {label}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-800 leading-relaxed">{ball.commentary}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        seq #{ball.seq} · {ball.aiGenerated ? 'AI commentary' : 'Live feed'} · {formatRelativeTime(ball.timestamp)}
                      </p>
                    </div>
                  </div>
                );
              })}
              {latestBalls.length === 0 && (
                <div className="px-6 py-8 text-center text-sm text-slate-500">
                  Deliveries appear here automatically every 3 seconds.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Rail: Prediction Status, Leaderboard Preview, Chat Preview */}
        <div className="space-y-6 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0F172A]">Next-Over Prediction</h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">Over {sb.nextPredictableOver}</span>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              {nextOverPick
                ? `Your pick for Over ${nextOverPick.over} is locked in: ${nextOverPick.bucket} runs.`
                : `Predict total runs in Innings ${sb.currentInnings}, Over ${sb.nextPredictableOver} before the first ball is bowled.`}
            </p>
            <button
              onClick={() => onNavigate('predictions')}
              className="mt-4 w-full rounded-lg bg-[#16A34A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15803D] transition-colors cursor-pointer"
            >
              {nextOverPick ? 'View Predictions' : 'Submit Prediction'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F172A]">
                <Trophy className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                Leaderboard Preview
              </h2>
              <button
                onClick={() => onNavigate('leaderboard')}
                className="text-xs font-semibold text-[#15803D] hover:underline cursor-pointer"
              >
                See all
              </button>
            </div>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-slate-500">Rankings update live as predicted overs complete.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {leaderboard.slice(0, 5).map((entry) => (
                  <div key={entry.userId} className="flex items-center justify-between py-2 text-sm">
                    <span className="truncate pr-2 text-slate-800">
                      <span className="font-mono text-xs text-slate-400 mr-2 tabular-nums">#{entry.rank}</span>
                      {entry.name}
                    </span>
                    <span className="font-mono font-semibold text-[#15803D] tabular-nums">{entry.totalPoints} pts</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-[#0F172A]">Fan Chat Preview</h2>
              <button
                onClick={() => onNavigate('chat')}
                className="text-xs font-semibold text-[#15803D] hover:underline cursor-pointer"
              >
                Join chat
              </button>
            </div>
            {chatMessages.length === 0 ? (
              <p className="text-xs text-slate-500">No messages yet. Be the first fan to cheer the match.</p>
            ) : (
              <div className="space-y-2.5">
                {chatMessages.slice(-4).map((msg) => (
                  <div key={msg.id} className="text-xs">
                    <span className="font-semibold text-[#0F172A]">{msg.username}: </span>
                    <span className="text-slate-600">{msg.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* Live Fan Poll */}
{poll && (
  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
    <div>
      <h2 className="text-sm font-semibold text-[#0F172A]">{poll.question}</h2>
      <p className="mt-1 text-xs text-slate-500">
        {poll.totalVotes} votes cast
      </p>
    </div>

    {pollError && (
      <p role="alert" className="text-xs text-red-600">{pollError}</p>
    )}

    {poll.options.map((opt) => {
      const selected = poll.userVote === opt.id;

      return (
        <button
          key={opt.id}
          type="button"
          disabled={pollBusy}
          onClick={() => void handleVote(opt.id)}
          className={`relative w-full overflow-hidden rounded-lg border px-3 py-3 text-left ${
            selected ? 'border-green-500' : 'border-slate-200'
          } disabled:opacity-70`}
        >
          <div
            className="absolute inset-y-0 left-0 bg-emerald-100/70"
            style={{ width: `${opt.percentage}%` }}
          />
          <div className="relative flex justify-between gap-2 text-xs">
            <span className="font-medium">
              {opt.label} {selected ? '(Your vote)' : ''}
            </span>
            <span className="font-mono">{opt.percentage}% · {opt.votes}</span>
          </div>
        </button>
      );
    })}

    {!user && (
      <button
        onClick={() => onNavigate('login')}
        className="text-xs font-semibold text-green-700"
      >
        Sign in to vote
      </button>
    )}
  </div>
)}

          {/* Over-by-over summary */}
          {activeInn && activeInn.overSummaries.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-[#0F172A] mb-3">Recent Overs</h2>
              <div className="space-y-2">
                {activeInn.overSummaries.slice(-4).reverse().map((ov) => (
                  <div key={`${ov.innings}-${ov.over}`} className="flex items-center justify-between text-xs">
                    <span className="text-slate-700">
                      <strong className="font-mono tabular-nums">Over {ov.over}</strong> · {ov.bowler}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {ov.runs} runs{ov.wickets > 0 ? `, ${ov.wickets}w` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Match Scorecard */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Full Match Scorecard</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Derived directly from immutable ball-by-ball records for Round {sb.round}.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Scorecard view">
            {(
              [
                ['inn1', sb.innings1 ? `1st · ${match.teamAShort}` : 'Innings 1'],
                ['inn2', sb.innings2 ? `2nd · ${match.teamBShort}` : 'Innings 2'],
                ['overs', 'Overs'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={scorecardTab === id}
                onClick={() => setScorecardTab(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scorecardTab === id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {scorecardTab === 'overs' ? (
          activeInn && activeInn.overSummaries.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-6 py-2.5">Over</th>
                    <th className="px-4 py-2.5">Bowler</th>
                    <th className="px-4 py-2.5">Deliveries</th>
                    <th className="px-4 py-2.5 text-right">Wkts</th>
                    <th className="px-6 py-2.5 text-right">Runs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...activeInn.overSummaries].reverse().map((ov) => (
                    <tr key={`${ov.innings}-${ov.over}`} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        Inn {ov.innings} · {ov.over}
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{ov.bowler}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {ov.balls.map((lbl, idx) => (
                            <span
                              key={idx}
                              className={`inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 font-mono text-[11px] font-bold tabular-nums ${formatBallBadgeClass(lbl)}`}
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">{ov.wickets}</td>
                      <td className="px-6 py-3 text-right font-mono font-bold text-[#0F172A] tabular-nums">{ov.runs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-6 py-8 text-center text-sm text-slate-500">No overs bowled in this innings yet.</div>
          )
        ) : !selectedScorecardInn ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            {scorecardTab === 'inn2' ? 'Second innings has not started yet.' : 'Waiting for first innings deliveries.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 px-6 py-3 text-xs text-slate-700">
              <span className="font-semibold text-[#0F172A]">
                {selectedScorecardInn.battingTeam}:{' '}
                <span className="font-mono tabular-nums">
                  {selectedScorecardInn.runs}/{selectedScorecardInn.wickets} ({selectedScorecardInn.overs} ov)
                </span>
              </span>
              <span className="font-mono tabular-nums text-slate-600">
                RR {selectedScorecardInn.runRate.toFixed(2)} · 4s/6s {selectedScorecardInn.fours}/{selectedScorecardInn.sixes} · Extras{' '}
                {selectedScorecardInn.extras.total} (wd {selectedScorecardInn.extras.wides}, nb{' '}
                {selectedScorecardInn.extras.noBalls}, b {selectedScorecardInn.extras.byes}, lb{' '}
                {selectedScorecardInn.extras.legByes})
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-6 py-2.5">Batter</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">R</th>
                    <th className="px-4 py-2.5 text-right">B</th>
                    <th className="px-4 py-2.5 text-right">4s</th>
                    <th className="px-4 py-2.5 text-right">6s</th>
                    <th className="px-6 py-2.5 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedScorecardInn.batters.map((batter) => (
                    <tr key={batter.name} className="hover:bg-slate-50/70">
                      <td className="px-6 py-2.5 font-medium text-slate-900 whitespace-nowrap">{batter.name}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {batter.out ? batter.dismissal || 'out' : 'not out'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">{batter.runs}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">{batter.balls}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">{batter.fours}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">{batter.sixes}</td>
                      <td className="px-6 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                        {batter.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                  {selectedScorecardInn.batters.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-6 py-6 text-center text-xs text-slate-500">
                        No batting records yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-6 py-2.5">Bowler</th>
                    <th className="px-4 py-2.5 text-right">O</th>
                    <th className="px-4 py-2.5 text-right">R</th>
                    <th className="px-4 py-2.5 text-right">W</th>
                    <th className="px-4 py-2.5 text-right">Wd</th>
                    <th className="px-4 py-2.5 text-right">Nb</th>
                    <th className="px-6 py-2.5 text-right">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedScorecardInn.bowlers.map((bowler) => (
                    <tr key={bowler.name} className="hover:bg-slate-50/70">
                      <td className="px-6 py-2.5 font-medium text-slate-900 whitespace-nowrap">{bowler.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">{bowler.overs}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-700 tabular-nums">{bowler.runs}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-[#15803D] tabular-nums">
                        {bowler.wickets}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">{bowler.wides}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">{bowler.noBalls}</td>
                      <td className="px-6 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                        {bowler.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {selectedScorecardInn.bowlers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-6 py-6 text-center text-xs text-slate-500">
                        No bowling records yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

interface CommentaryViewProps {
  match: MatchInfo | null;
  balls: BallRecord[];
  onRefresh: () => void;
}

export function CommentaryView({ match, balls, onRefresh }: CommentaryViewProps) {
  const [filter, setFilter] = useState<'all' | 'wickets' | 'boundaries' | 'extras'>('all');
  const [inningsFilter, setInningsFilter] = useState<'all' | 1 | 2>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const round = match?.currentRound;
    const normalized = query.trim().toLowerCase();
    return [...balls]
      .filter((b) => (round ? b.round === round : true))
      .filter((b) => (inningsFilter === 'all' ? true : b.innings === inningsFilter))
      .filter((b) => {
        if (filter === 'wickets') return b.wickets > 0;
        if (filter === 'boundaries') return b.runs === 4 || b.runs === 6;
        if (filter === 'extras') return b.extras > 0;
        return true;
      })
      .filter((b) => {
        if (!normalized) return true;
        return (
          b.batter.toLowerCase().includes(normalized) ||
          b.bowler.toLowerCase().includes(normalized) ||
          b.commentary.toLowerCase().includes(normalized)
        );
      })
      .sort((a, b) => b.seq - a.seq);
  }, [balls, filter, inningsFilter, match?.currentRound, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">Ball-by-Ball Commentary</h1>
          <p className="mt-1 text-sm text-slate-600">
            Simulated demo feed synced via WebSocket · {filtered.length} deliveries shown
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Sync Missed Balls
        </button>
      </div>

      {/* Interactive Filter Segmented Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              ['all', 'All Balls'],
              ['wickets', 'Wickets'],
              ['boundaries', 'Boundaries'],
              ['extras', 'Extras'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              ['all', 'All Innings'],
              [1, 'Innings 1'],
              [2, 'Innings 2'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={String(id)}
              onClick={() => setInningsFilter(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                inningsFilter === id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search commentary by player or text..."
          aria-label="Search commentary"
          className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
        />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
        {filtered.map((ball) => {
          const label = formatBallBadgeLabel(ball);
          return (
            <article key={ball.seq} className="flex items-start gap-4 px-6 py-4 hover:bg-slate-50/70">
              <div className="w-16 shrink-0 text-center">
                <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                  {ball.over - 1}.{ball.ball}
                </div>
                <span
                  className={`mt-1 inline-flex h-7 min-w-8 items-center justify-center rounded-md px-1.5 font-mono text-xs font-bold tabular-nums ${formatBallBadgeClass(label)}`}
                >
                  {label}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">
                    {ball.bowler} to {ball.batter}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Innings {ball.innings}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">seq #{ball.seq}</span>
                  <span aria-hidden="true">·</span>
                  <span>{ball.aiGenerated ? 'AI commentary' : 'Standard commentary'}</span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-900">{ball.commentary}</p>
              </div>
              <time className="hidden sm:block shrink-0 font-mono text-xs text-slate-400 tabular-nums">
                {formatRelativeTime(ball.timestamp)}
              </time>
            </article>
          );
        })}
        {filtered.length === 0 && (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No deliveries match the current filter.
          </div>
        )}
      </div>
    </div>
  );
}
