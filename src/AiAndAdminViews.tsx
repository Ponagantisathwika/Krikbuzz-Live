import React, { useEffect, useState } from 'react';
import { BarChart3, FileText, Pause, Play, RotateCcw, Send, ShieldCheck, Sparkles, Users, Zap } from 'lucide-react';
import { apiRequest, ApiError, formatRelativeTime } from '../lib/api';
import type {
  AdminUserSummary,
  BallRecord,
  InningsSummary,
  MatchAnalysis,
  MatchInfo,
  PublicUser,
  RuntimeStatus,
  ScreenId,
} from '../types';

interface QaItem {
  id: string;
  question: string;
  answer: string;
  source: 'gemini' | 'fallback';
  lastSeq: number;
  timestamp: string;
}

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the best bowler?',
  'How many runs have been scored?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many extras have been conceded?',
  'What happened in the previous over?',
  'How many boundaries have been scored?',
];

interface AskMatchViewProps {
  match: MatchInfo | null;
  summaries: InningsSummary[];
  user: PublicUser | null;
  status: RuntimeStatus | null;
  onSummaryCreated: (summary: InningsSummary) => void;
}

export function AskMatchView({ match, summaries, user, status, onSummaryCreated }: AskMatchViewProps) {
  const [tab, setTab] = useState<'ask' | 'analysis' | 'summaries'>('ask');
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState<QaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<MatchAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const loadAnalysis = async () => {
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const res = await apiRequest<MatchAnalysis>('/api/matches/demo/analysis');
      setAnalysis(res);
    } catch (err) {
      setAnalysisError(err instanceof ApiError ? err.message : 'Unable to load match analysis.');
    } finally {
      setAnalysisLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'analysis') {
      void loadAnalysis();
    }
  }, [tab]);

  const ask = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ answer: string; source: 'gemini' | 'fallback'; lastSeq: number }>(
        '/api/matches/demo/ask',
        {
          method: 'POST',
          body: { question: trimmed },
        }
      );
      setItems((prev) => [
        {
          id: `${Date.now()}`,
          question: trimmed,
          answer: res.answer,
          source: res.source,
          lastSeq: res.lastSeq ?? match?.scoreboard.lastSeq ?? 0,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to query match AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  const handleGenerateSummary = async (inningsNum: number) => {
    setSummaryBusy(true);
    setSummaryError(null);
    setSummaryNotice(null);
    try {
      const res = await apiRequest<{ summary: InningsSummary }>('/api/matches/demo/summary', {
        method: 'POST',
        body: { innings: inningsNum },
      });
      onSummaryCreated(res.summary);
      setSummaryNotice(
        `Saved Innings ${res.summary.innings} summary (${res.summary.aiGenerated ? 'Gemini AI' : 'Factual fallback'}).`
      );
    } catch (err) {
      setSummaryError(err instanceof ApiError ? err.message : 'Unable to generate summary.');
    } finally {
      setSummaryBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="rounded-xl bg-[#0B1221] p-6 text-white lg:col-span-8 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-[#4ADE80]">Grounded Gemini AI</p>
            <h1 className="mt-1 font-display text-4xl font-bold tracking-tight text-white">Match Intelligence</h1>
            <p className="mt-2 max-w-xl text-sm text-slate-300 leading-relaxed">
              Ask grounded questions, inspect phase-by-phase run rates and top performers, or review persisted innings
              summaries built strictly from stored delivery records.
            </p>
          </div>

          <div className="mt-6 inline-flex w-fit items-center gap-1 rounded-lg bg-white/10 p-1" role="tablist">
            {(
              [
                ['ask', 'Ask the Match', Sparkles],
                ['analysis', 'Player & Phase Analysis', BarChart3],
                ['summaries', 'Innings Summaries', FileText],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === id ? 'bg-[#16A34A] text-white' : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-[#0B1221] lg:col-span-4 relative min-h-[180px]">
          <img
            src="/src/assets/images/cricket_ball_editorial_1797963781527.jpg"
            alt="Polished crimson leather cricket ball on dark slate surface"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
            className="h-full w-full object-cover opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1221]/90 via-transparent to-transparent flex items-end p-5">
            <div className="text-xs text-slate-200">
              <div className="font-semibold text-white">Live Grounding Snapshot</div>
              <div className="font-mono tabular-nums mt-0.5">
                {match
                  ? `${match.scoreboard.battingTeam} ${match.scoreboard.totalRuns}/${match.scoreboard.totalWickets} · seq #${match.scoreboard.lastSeq}`
                  : 'Connecting to match record...'}
              </div>
              {status && (
                <div className="mt-1 text-[11px] text-amber-200">
                  {status.gemini?.available
                    ? 'Gemini AI active (grounded)'
                    : status.gemini?.coolingDown
                      ? 'Gemini cooling down · using direct scoreboard facts'
                      : status.geminiConfigured
                        ? 'AI fallback ready · using direct scoreboard facts'
                        : 'Grounded scoreboard mode active'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {tab === 'ask' && (
        <div className="space-y-5">
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Who is the top scorer right now?"
              aria-label="Ask a question about the match"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
            />
            <button
              type="submit"
              disabled={loading || question.trim().length < 3}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {loading ? 'Analyzing...' : 'Ask'}
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void ask(q)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-[#16A34A] hover:text-[#15803D] transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="space-y-4">
            {items.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <Sparkles className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
                <h2 className="mt-3 text-base font-semibold text-[#0F172A]">Ask anything about the current match</h2>
                <p className="mt-1 text-sm text-slate-500">Pick one of the quick questions above or type your own.</p>
              </div>
            ) : (
              items.map((item) => (
                <div key={item.id} className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-2">
                    <span className="font-semibold text-slate-900">Q: {item.question}</span>
                    <span className="font-mono tabular-nums">
                      {item.source === 'gemini' ? 'Gemini AI · Grounded' : 'Direct scoreboard facts'} · seq #{item.lastSeq}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-800">{item.answer}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'analysis' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Phase run rates and player leaders calculated live from stored ball deliveries.
            </p>
            <button
              type="button"
              onClick={() => void loadAnalysis()}
              disabled={analysisLoading}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              {analysisLoading ? 'Refreshing...' : 'Refresh Analysis'}
            </button>
          </div>

          {analysisError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {analysisError}
            </div>
          )}

          {analysis && (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {analysis.phases.map((phase) => (
                  <div key={phase.label} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="text-xs font-semibold text-[#15803D]">{phase.label}</div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="font-display text-4xl font-bold text-[#0F172A] tabular-nums">
                        {phase.runs}/{phase.wickets}
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">({phase.overs} ov)</span>
                    </div>
                    <div className="mt-2 text-xs text-slate-600 font-mono tabular-nums">
                      Run Rate: {phase.runRate.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="border-b border-slate-200 px-6 py-4">
                    <h2 className="text-base font-semibold text-[#0F172A]">Top Batters (Current Round)</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 font-semibold text-slate-600">
                        <tr>
                          <th className="px-5 py-2.5">Batter</th>
                          <th className="px-3 py-2.5 text-right">R (B)</th>
                          <th className="px-3 py-2.5 text-right">4s/6s</th>
                          <th className="px-5 py-2.5 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analysis.topBatters.map((b) => (
                          <tr key={`${b.innings}-${b.name}`}>
                            <td className="px-5 py-2.5 font-medium text-slate-900">
                              {b.name}
                              <span className="block text-[11px] font-normal text-slate-500">{b.team}</span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                              {b.runs} ({b.balls})
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {b.fours}/{b.sixes}
                            </td>
                            <td className="px-5 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                              {b.strikeRate.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                        {analysis.topBatters.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-5 py-6 text-center text-slate-500">
                              No batting statistics yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="border-b border-slate-200 px-6 py-4">
                    <h2 className="text-base font-semibold text-[#0F172A]">Top Bowlers (Current Round)</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 font-semibold text-slate-600">
                        <tr>
                          <th className="px-5 py-2.5">Bowler</th>
                          <th className="px-3 py-2.5 text-right">O</th>
                          <th className="px-3 py-2.5 text-right">W/R</th>
                          <th className="px-5 py-2.5 text-right">Econ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {analysis.topBowlers.map((b) => (
                          <tr key={`${b.innings}-${b.name}`}>
                            <td className="px-5 py-2.5 font-medium text-slate-900">
                              {b.name}
                              <span className="block text-[11px] font-normal text-slate-500">{b.team}</span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">{b.overs}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-[#15803D] tabular-nums">
                              {b.wickets}/{b.runs}
                            </td>
                            <td className="px-5 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                              {b.economy.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                        {analysis.topBowlers.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-5 py-6 text-center text-slate-500">
                              No bowling statistics yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'summaries' && (
        <div className="space-y-4">
          {user?.role === 'admin' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
              <div className="text-sm text-slate-700">
                <strong className="text-[#0F172A]">Admin action:</strong> Generate and persist an innings summary from
                current database deliveries.
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={summaryBusy}
                  onClick={() => void handleGenerateSummary(1)}
                  className="rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {summaryBusy ? 'Generating...' : 'Summarize Inn 1'}
                </button>
                {match?.scoreboard.innings2 && (
                  <button
                    type="button"
                    disabled={summaryBusy}
                    onClick={() => void handleGenerateSummary(2)}
                    className="rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 cursor-pointer"
                  >
                    {summaryBusy ? 'Generating...' : 'Summarize Inn 2'}
                  </button>
                )}
              </div>
            </div>
          )}

          {summaryNotice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              {summaryNotice}
            </div>
          )}
          {summaryError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {summaryError}
            </div>
          )}

          {summaries.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No persisted innings summaries recorded yet. Summaries appear automatically when an innings concludes.
            </div>
          ) : (
            summaries.map((sum) => (
              <article key={sum.id} className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#0F172A]">
                    Round {sum.round} · Innings {sum.innings} · {sum.battingTeam} ({sum.score} in {sum.overs} ov)
                  </h2>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {sum.aiGenerated ? 'Gemini AI' : 'Factual fallback'} · RR {sum.runRate}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-slate-700">{sum.summary}</p>
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {sum.highlights.map((h, idx) => (
                    <li key={idx} className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
                      <strong className="font-mono text-[#15803D] mr-1.5">0{idx + 1}.</strong>
                      {h}
                    </li>
                  ))}
                </ul>
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}

interface AdminDashboardViewProps {
  user: PublicUser | null;
  status: RuntimeStatus | null;
  balls: BallRecord[];
  onAuthSuccess: (token: string, user: PublicUser) => void;
  onStatusRefresh: () => void;
  onMatchUpdated: (match: { title: string; venue: string }) => void;
  onNavigate: (screen: ScreenId) => void;
}

interface AdminOverview {
  match: MatchInfo;
  moderationLogs: Array<{
    id: string;
    username: string;
    category: string;
    reason: string;
    snippet: string;
    source: string;
    timestamp: string;
  }>;
  userCount: number;
  connectedClients: number;
  totalBallsInRound: number;
  lastSeq: number;
  simulator: { running: boolean; intervalMs: number; totalSimulated: number };
  storage: { mode: string; label: string; connected: boolean };
  pubsub: { mode: string; label: string };
  geminiConfigured: boolean;
}

export function AdminDashboardView({
  user,
  status,
  balls,
  onAuthSuccess,
  onStatusRefresh,
  onMatchUpdated,
  onNavigate,
}: AdminDashboardViewProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Match details editor state
  const [editTitle, setEditTitle] = useState('');
  const [editVenue, setEditVenue] = useState('');

  // First-run Admin Claim form state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');

  const loadOverview = async () => {
    if (!user || user.role !== 'admin') return;
    setLoading(true);
    try {
      const [res, usersRes] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<{ users: AdminUserSummary[] }>('/api/admin/users'),
      ]);
      setOverview(res);
      setAdminUsers(usersRes.users);
      setEditTitle((prev) => prev || res.match.title);
      setEditVenue((prev) => prev || res.match.venue);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load admin overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, [user]);

  const handleSaveMatchDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<{ match: { title: string; venue: string } }>('/api/admin/matches/demo', {
        method: 'PATCH',
        body: { title: editTitle.trim(), venue: editVenue.trim() },
      });
      onMatchUpdated(res.match);
      setEditTitle(res.match.title);
      setEditVenue(res.match.venue);
      setMessage(`Updated match details: ${res.match.title} · ${res.match.venue}`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update match details.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRoleToggle = async (targetUser: AdminUserSummary) => {
    const nextRole = targetUser.role === 'admin' ? 'fan' : 'admin';
    setActionBusy(true);
    setMessage(null);
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}/role`, {
        method: 'PATCH',
        body: { role: nextRole },
      });
      setMessage(`Updated ${targetUser.name} role to ${nextRole}.`);
      await loadOverview();
      onStatusRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to change user role.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSimulate = async (action: string, outcome?: string) => {
    setActionBusy(true);
    setMessage(null);
    setError(null);
    try {
      const res = await apiRequest<any>('/api/matches/demo/simulate', {
        method: 'POST',
        body: { action, outcome },
      });
      if (action === 'pause') setMessage('Automatic ball simulator paused.');
      else if (action === 'resume') setMessage('Automatic ball simulator resumed.');
      else if (action === 'reset') setMessage(`Started new match round. Seq #${res.ball?.seq}`);
      else setMessage(`Simulated delivery seq #${res.ball?.seq}: ${res.ball?.commentary}`);
      await loadOverview();
      onStatusRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Simulation command failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; user: PublicUser }>('/api/auth/claim-admin', {
        method: 'POST',
        body: {
          name: adminName.trim(),
          email: adminEmail.trim(),
          password: adminPassword,
          passcode: adminPasscode,
        },
      });
      onAuthSuccess(res.token, res.user);
      onStatusRefresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create admin account.');
    } finally {
      setActionBusy(false);
    }
  };

  if (!user || user.role !== 'admin') {
    const canSetupFirstAdmin = status && (!status.hasAdmin || status.adminPasscodeConfigured);
    return (
      <div className="mx-auto max-w-lg space-y-6 py-4">
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <ShieldCheck className="h-9 w-9 text-[#15803D]" aria-hidden="true" />
          <h1 className="mt-3 font-display text-3xl font-bold text-[#0F172A]">Admin Access Required</h1>
          <p className="mt-2 text-sm text-slate-600">
            {user
              ? `You are currently signed in as ${user.name} (${user.role}). Only server-authorized admin accounts can control match simulation or inspect moderation logs.`
              : 'Sign in with an administrator account to manage the live demo match simulator and moderation logs.'}
          </p>

          {!canSetupFirstAdmin && (
            <div className="mt-6 flex gap-3">
              <button
                onClick={() => onNavigate('login')}
                className="rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] cursor-pointer"
              >
                Sign In as Admin
              </button>
              <button
                onClick={() => onNavigate('dashboard')}
                className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Back to Match
              </button>
            </div>
          )}

          {canSetupFirstAdmin && (
            <form onSubmit={handleClaimAdmin} className="mt-6 space-y-4 border-t border-slate-200 pt-6">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">
                  {status?.adminPasscodeConfigured ? 'Create Admin Account with Passcode' : 'First-Run Admin Setup'}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {status?.adminPasscodeConfigured
                    ? 'Enter your configured server ADMIN_PASSCODE to register an admin account.'
                    : 'No admin account exists yet. Set up the initial administrator account now—this form locks automatically once created.'}
                </p>
              </div>
              {error && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}
              <div>
                <label htmlFor="claim-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Admin full name
                </label>
                <input
                  id="claim-name"
                  type="text"
                  required
                  placeholder="e.g. Match Administrator"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                />
              </div>
              <div>
                <label htmlFor="claim-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Admin email address
                </label>
                <input
                  id="claim-email"
                  type="email"
                  required
                  placeholder="admin@example.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                />
              </div>
              <div>
                <label htmlFor="claim-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Password (8+ characters)
                </label>
                <input
                  id="claim-password"
                  type="password"
                  required
                  minLength={8}
                  placeholder="Create a strong password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                />
              </div>
              {status?.adminPasscodeConfigured && (
                <div>
                  <label htmlFor="claim-passcode" className="block text-xs font-medium text-slate-700 mb-1">
                    Server ADMIN_PASSCODE
                  </label>
                  <input
                    id="claim-passcode"
                    type="password"
                    required
                    placeholder="Enter configured admin passcode"
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={actionBusy}
                className="w-full rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {actionBusy ? 'Creating Admin...' : 'Claim Admin Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6">
        <div>
          <p className="text-xs font-semibold text-[#15803D]">Protected Admin Console</p>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">Match Control &amp; Moderation</h1>
        </div>
        <button
          onClick={() => void loadOverview()}
          disabled={loading}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          Refresh Metrics
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Key Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Connected WS Fans</div>
          <div className="mt-1 font-display text-4xl font-bold text-[#0F172A] tabular-nums">
            {overview?.connectedClients ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Last Sequence #</div>
          <div className="mt-1 font-display text-4xl font-bold text-[#0F172A] tabular-nums">
            {overview?.lastSeq ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Registered Fans</div>
          <div className="mt-1 font-display text-4xl font-bold text-[#0F172A] tabular-nums">
            {overview?.userCount ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Storage Backend</div>
          <div className="mt-2 text-sm font-semibold text-[#0F172A]">
            {overview?.storage.label ?? status?.storage.label ?? 'Checking...'}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Pub/Sub: {overview?.pubsub.label ?? status?.pubsub.label ?? 'In-Process'}
          </div>
          {status?.storage.lastError && (
            <div className="mt-1 text-[11px] text-amber-700">{status.storage.lastError}</div>
          )}
          {status?.pubsub.lastError && (
            <div className="mt-1 text-[11px] text-amber-700">{status.pubsub.lastError}</div>
          )}
        </div>
      </div>

      {/* Simulation Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Manual Delivery &amp; Simulator Controls</h2>
            <p className="text-xs text-slate-500">
              Auto-simulator status:{' '}
              <strong className={overview?.simulator.running ? 'text-[#15803D]' : 'text-amber-600'}>
                {overview?.simulator.running ? 'Running (every 3s)' : 'Paused'}
              </strong>{' '}
              · Round {overview?.match.currentRound ?? 1}, Inn {overview?.match.currentInnings ?? 1} ({overview?.match.status ?? 'live'}) · Gemini AI:{' '}
              {status?.gemini?.available
                ? 'Active'
                : status?.gemini?.coolingDown
                  ? 'Cooling down (fallback active)'
                  : overview?.geminiConfigured
                    ? 'Configured'
                    : 'Fallback mode'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {overview?.simulator.running ? (
              <button
                disabled={actionBusy}
                onClick={() => void handleSimulate('pause')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause Auto
              </button>
            ) : (
              <button
                disabled={actionBusy}
                onClick={() => void handleSimulate('resume')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15803D] cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Resume Auto
              </button>
            )}
            <button
              disabled={actionBusy}
              onClick={() => void handleSimulate('reset')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              New Match Round
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            disabled={actionBusy}
            onClick={() => void handleSimulate('step')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            Next Random Ball
          </button>
          {(
            [
              ['four', 'Trigger Four'],
              ['six', 'Trigger Six'],
              ['wicket', 'Trigger Wicket'],
              ['wide', 'Trigger Wide'],
              ['no_ball', 'Trigger No Ball'],
              ['dot', 'Trigger Dot'],
            ] as const
          ).map(([outcome, label]) => (
            <button
              key={outcome}
              disabled={actionBusy}
              onClick={() => void handleSimulate('step', outcome)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-[#16A34A] hover:text-[#15803D] cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Ball History */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-[#0F172A]">Recent Stored Deliveries</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Seq</th>
                  <th className="px-4 py-2.5">Over</th>
                  <th className="px-4 py-2.5">Outcome</th>
                  <th className="px-4 py-2.5">Batter / Bowler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...balls]
                  .sort((a, b) => b.seq - a.seq)
                  .slice(0, 10)
                  .map((b) => (
                    <tr key={b.seq}>
                      <td className="px-4 py-2.5 font-mono tabular-nums">#{b.seq}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">
                        I{b.innings} {b.over - 1}.{b.ball}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-semibold">
                        {b.wickets > 0 ? 'WICKET' : `${b.runs + b.extras} (${b.extraType})`}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 truncate max-w-[160px]">
                        {b.batter} / {b.bowler}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Chat Moderation Audit Log */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-[#0F172A]">Chat Moderation Activity</h2>
          </div>
          {(overview?.moderationLogs ?? []).length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No blocked chat messages recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {overview!.moderationLogs.map((log) => (
                <div key={log.id} className="px-5 py-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A]">
                      {log.username} · {log.category} ({log.source})
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">{formatRelativeTime(log.timestamp)}</span>
                  </div>
                  <p className="mt-1 text-red-700">{log.reason}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {/* Match Details Editor */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-semibold text-[#0F172A]">Match Details Editor</h2>
        <form onSubmit={handleSaveMatchDetails} className="grid grid-cols-1 gap-4 sm:grid-cols-12 items-end">
          <div className="sm:col-span-5">
            <label htmlFor="match-title" className="block text-xs font-medium text-slate-700 mb-1">
              Match title
            </label>
            <input
              id="match-title"
              type="text"
              required
              minLength={3}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor="match-venue" className="block text-xs font-medium text-slate-700 mb-1">
              Venue
            </label>
            <input
              id="match-venue"
              type="text"
              required
              minLength={3}
              value={editVenue}
              onChange={(e) => setEditVenue(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={actionBusy}
              className="w-full rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              Save Match
            </button>
          </div>
        </form>
      </section>

      {/* User Management */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="inline-flex items-center gap-2 text-base font-semibold text-[#0F172A]">
            <Users className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
            User Management ({adminUsers.length})
          </h2>
          <span className="text-xs text-slate-500">Promote or demote fan accounts</span>
        </div>
        {adminUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No registered users loaded.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-2.5">User</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5 text-right">Predictions</th>
                  <th className="px-4 py-2.5 text-right">Points</th>
                  <th className="px-6 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adminUsers.map((u) => {
                  const isSelf = u.id === user.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3">
                        <div className="font-semibold text-[#0F172A]">
                          {u.name}
                          {isSelf && <span className="ml-1.5 font-normal text-[#15803D]">(You)</span>}
                        </div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700 capitalize">{u.role}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums">
                        {u.totalPredictions}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#15803D] tabular-nums">
                        {u.totalPoints}
                      </td>
                      <td className="px-6 py-3 text-right">
                        <button
                          type="button"
                          disabled={actionBusy || isSelf}
                          onClick={() => void handleRoleToggle(u)}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:border-[#16A34A] hover:text-[#15803D] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                        >
                          {u.role === 'admin' ? 'Demote to Fan' : 'Promote to Admin'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
