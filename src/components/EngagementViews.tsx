import React, { useEffect, useRef, useState } from 'react';
import { Lock, Send, Trophy } from 'lucide-react';
import { apiRequest, ApiError, formatRelativeTime } from '../lib/api';
import type {
  ChatMessage,
  LeaderboardEntry,
  MatchInfo,
  PollSummary,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  ScreenId,
} from '../types';

interface PredictionsViewProps {
  match: MatchInfo | null;
  user: PublicUser | null;
  myPredictions: PredictionRecord[];
  poll: PollSummary | null;
  onPollUpdated: (poll: PollSummary) => void;
  onPredictionCreated: (prediction: PredictionRecord) => void;
  onNavigate: (screen: ScreenId) => void;
}

const BUCKET_OPTIONS: Array<{ id: PredictionBucket; title: string; subtitle: string }> = [
  { id: '0-5', title: '0–5 runs', subtitle: 'Tight over or wicket maiden' },
  { id: '6-10', title: '6–10 runs', subtitle: 'Balanced T20 scoring over' },
  { id: '11+', title: '11+ runs', subtitle: 'High-scoring boundary over' },
];

export function PredictionsView({
  match,
  user,
  myPredictions,
  poll,
  onPollUpdated,
  onPredictionCreated,
  onNavigate,
}: PredictionsViewProps) {
  const sb = match?.scoreboard;
  const [selectedOver, setSelectedOver] = useState<number>(sb?.nextPredictableOver ?? 1);
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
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

 useEffect(() => {
  if (!sb) return;

  const firstOver = sb.nextPredictableOver;
  const lastOver = Math.min(match?.totalOvers ?? firstOver, firstOver + 3);

  if (selectedOver < firstOver || selectedOver > lastOver) {
    setSelectedOver(firstOver);
  }
}, [sb?.nextPredictableOver, match?.totalOvers, selectedOver]);

  const overOptions = [];
  if (match && sb) {
    for (let o = sb.nextPredictableOver; o <= Math.min(match.totalOvers, sb.nextPredictableOver + 3); o++) {
      overOptions.push(o);
    }
  }

  const existingForSelected = myPredictions.find(
    (p) => sb && p.round === sb.round && p.innings === sb.currentInnings && p.over === selectedOver
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ prediction: PredictionRecord }>('/api/matches/demo/predictions', {
        method: 'POST',
        body: {
          innings: sb.currentInnings,
          over: selectedOver,
          bucket,
        },
      });
      onPredictionCreated(res.prediction);
      setSuccess(`Prediction locked: ${res.prediction.bucket} runs for Innings ${res.prediction.innings}, Over ${res.prediction.over}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to submit prediction.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#0F172A]">Next-Over Predictions</h1>
            <p className="mt-1 text-sm text-slate-600">
              Predict the exact run bucket before an over begins. One pick per over; locked automatically once bowled.
            </p>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div><strong className="text-[#15803D]">10 pts</strong> exact bucket</div>
            <div><strong className="text-slate-900">3 pts</strong> adjacent bucket</div>
            <div><strong className="text-slate-500">0 pts</strong> opposite bucket</div>
          </div>
        </div>
      </div>

      {!user ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <Lock className="mx-auto h-9 w-9 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 font-display text-2xl font-bold text-[#0F172A]">Sign in to lock in predictions</h2>
          <p className="mt-1 text-sm text-slate-600">Authenticated fans earn points automatically when each over finishes.</p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              onClick={() => onNavigate('login')}
              className="rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] cursor-pointer"
            >
              Sign In
            </button>
            <button
              onClick={() => onNavigate('signup')}
              className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                Innings {sb?.currentInnings ?? 1} · Current Over {sb?.currentOverNumber ?? 1} ({sb?.overs ?? '0.0'} ov)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose an upcoming unstarted over below.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {overOptions.map((o) => (
                <button
                  type="button"
                  key={o}
                  onClick={() => {
                    setSelectedOver(o);
                    setError(null);
                    setSuccess(null);
                  }}
                  className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                    selectedOver === o ? 'bg-white text-[#0F172A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Over {o}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              {success}
            </div>
          )}

          {existingForSelected ? (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#0F172A]">
                  Locked prediction for Over {existingForSelected.over}: {existingForSelected.bucket} runs
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {existingForSelected.status === 'settled'
                    ? `Settled: ${existingForSelected.actualRuns} runs scored (${existingForSelected.actualBucket}) · Awarded +${existingForSelected.points} pts`
                    : 'Waiting for Over to complete. Locked predictions cannot be changed.'}
                </p>
              </div>
              <Lock className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {BUCKET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBucket(opt.id)}
                    className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      bucket === opt.id
                        ? 'border-[#16A34A] bg-emerald-50/60 ring-1 ring-[#16A34A]'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="font-display text-2xl font-bold text-[#0F172A] tabular-nums">{opt.title}</div>
                    <div className="mt-1 text-xs text-slate-600">{opt.subtitle}</div>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-slate-500">
                  Submitting locks <strong className="text-slate-800">{bucket} runs</strong> for Over {selectedOver}.
                </span>
                <button
                  type="submit"
                  disabled={submitting || !sb || sb.status === 'completed'}
                  className="rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {submitting ? 'Submitting...' : `Lock Prediction for Over ${selectedOver}`}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {/* User Predictions History */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-6 py-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0F172A]">Your Submitted Predictions</h2>
          <button
            onClick={() => onNavigate('leaderboard')}
            className="text-xs font-semibold text-[#15803D] hover:underline cursor-pointer"
          >
            View live leaderboard
          </button>
        </div>
        {myPredictions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No predictions recorded yet for this account.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Innings / Over</th>
                  <th className="px-6 py-3">Predicted</th>
                  <th className="px-6 py-3">Actual Runs</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {myPredictions.map((p) => (
                  <tr key={p.id}>
                    <td className="px-6 py-3 font-mono tabular-nums text-slate-900">
                      Inn {p.innings} · Over {p.over}
                    </td>
                    <td className="px-6 py-3 font-medium text-slate-800">{p.bucket} runs</td>
                    <td className="px-6 py-3 font-mono tabular-nums text-slate-600">
                      {p.actualRuns !== null ? `${p.actualRuns} (${p.actualBucket})` : '—'}
                    </td>
                    <td className="px-6 py-3 text-slate-600">
                      {p.status === 'settled' ? 'Settled' : 'Pending over completion'}
                    </td>
                    <td className="px-6 py-3 text-right font-mono font-bold tabular-nums text-[#15803D]">
                      {p.points !== null ? `+${p.points}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Live Fan Poll */}
      {poll && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">{poll.question}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live fan poll synced over WebSocket ·{' '}
                <span className="font-mono tabular-nums">{poll.totalVotes}</span>{' '}
                {poll.totalVotes === 1 ? 'vote' : 'votes'} cast
              </p>
            </div>
            {!user && (
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="text-xs font-semibold text-[#15803D] hover:underline cursor-pointer"
              >
                Sign in to vote
              </button>
            )}
          </div>

          {pollError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
              {pollError}
            </div>
          )}

          <div className="space-y-2.5">
            {poll.options.map((opt) => {
              const selected = poll.userVote === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={pollBusy}
                  onClick={() => void handleVote(opt.id)}
                  className={`relative w-full overflow-hidden rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer disabled:opacity-70 ${
                    selected
                      ? 'border-[#16A34A] ring-1 ring-[#16A34A]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`absolute inset-y-0 left-0 transition-all duration-500 ${
                      selected ? 'bg-emerald-100/80' : 'bg-slate-100/90'
                    }`}
                    style={{ width: `${opt.percentage}%` }}
                    aria-hidden="true"
                  />
                  <div className="relative flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium text-[#0F172A]">
                      {opt.label}
                      {selected && <span className="ml-2 text-xs font-semibold text-[#15803D]">(Your vote)</span>}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap shrink-0">
                      {opt.percentage}% · {opt.votes}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

interface LeaderboardViewProps {
  leaderboard: LeaderboardEntry[];
  currentUser: PublicUser | null;
  onRefresh: () => void;
}

export function LeaderboardView({ leaderboard, currentUser, onRefresh }: LeaderboardViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">Live Prediction Leaderboard</h1>
          <p className="mt-1 text-sm text-slate-600">
            Automatically recalculated and pushed over WebSocket whenever an over completes.
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
        >
          Refresh Rankings
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {leaderboard.length === 0 ? (
          <div className="p-12 text-center">
            <Trophy className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-[#0F172A]">No settled predictions yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Submit a prediction for the upcoming over. Rankings appear as soon as that over ends.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Rank</th>
                  <th className="px-6 py-3">Fan</th>
                  <th className="px-6 py-3 text-right">Exact (10 pts)</th>
                  <th className="px-6 py-3 text-right">Adjacent (3 pts)</th>
                  <th className="px-6 py-3 text-right">Total Picks</th>
                  <th className="px-6 py-3 text-right">Total Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaderboard.map((entry) => {
                  const isMe = currentUser?.id === entry.userId;
                  return (
                    <tr key={entry.userId} className={isMe ? 'bg-emerald-50/60' : 'hover:bg-slate-50'}>
                      <td className="px-6 py-3.5 font-mono font-bold tabular-nums text-[#0F172A]">#{entry.rank}</td>
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        {entry.name}
                        {isMe && <span className="ml-2 text-xs font-semibold text-[#15803D]">(You)</span>}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-700">
                        {entry.correctPredictions}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-700">
                        {entry.adjacentPredictions}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono tabular-nums text-slate-600">
                        {entry.totalPredictions}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono text-base font-bold tabular-nums text-[#15803D]">
                        {entry.totalPoints}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

interface FanChatViewProps {
  messages: ChatMessage[];
  user: PublicUser | null;
  connectedClients: number;
  onMessageSent: (msg: ChatMessage) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function FanChatView({ messages, user, connectedClients, onMessageSent, onNavigate }: FanChatViewProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      const res = await apiRequest<{ message: ChatMessage }>('/api/matches/demo/chat', {
        method: 'POST',
        body: { text: trimmed },
      });
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setError(`Blocked by AI moderation: ${err.message}`);
        } else if (err.status === 429) {
          setError(err.message);
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to send message.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">Live Fan Chat</h1>
          <p className="mt-1 text-xs text-slate-600">
            AI-moderated real-time room · Rate limit: 5 messages per 10 seconds · {connectedClients} fans watching
          </p>
        </div>
      </div>

      <div className="flex h-[520px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="kb-scroll flex-1 overflow-y-auto p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">
              No messages in the room yet. Start the conversation!
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = user?.id === msg.userId;
              return (
                <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">{msg.username}</span>
                    <span className="font-mono tabular-nums">{formatRelativeTime(msg.timestamp)}</span>
                  </div>
                  <div
                    className={`max-w-[80%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                      isMine ? 'bg-[#0F172A] text-white' : 'bg-slate-100 text-slate-900'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <div className="border-t border-slate-200 bg-slate-50 p-4">
          {error && (
            <div
              role="alert"
              className={`mb-3 rounded-lg border px-3.5 py-2 text-xs ${
                error.toLowerCase().includes('rate limit')
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {error}
            </div>
          )}

          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-600">Sign in to post messages in the live match chat.</span>
              <button
                onClick={() => onNavigate('login')}
                className="rounded-lg bg-[#16A34A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15803D] cursor-pointer"
              >
                Sign In to Chat
              </button>
            </div>
          ) : (
            <form onSubmit={handleSend} className="space-y-1.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={300}
                  placeholder="Share your reaction to the match..."
                  aria-label="Chat message"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Send
                </button>
              </div>
              <div className="flex justify-end text-[11px] font-mono text-slate-500 tabular-nums">
                {text.length}/300
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
