import { ArrowRight, MessageSquare, ShieldCheck, Sparkles, Trophy, Wifi } from 'lucide-react';
import type { MatchInfo, ScreenId } from '../types';
import { formatBallBadgeClass } from '../lib/api';

interface LandingViewProps {
  match: MatchInfo | null;
  wsStatus: string;
  connectedClients: number;
  onNavigate: (screen: ScreenId) => void;
  isAuthenticated: boolean;
}

export function LandingView({ match, wsStatus, connectedClients, onNavigate, isAuthenticated }: LandingViewProps) {
  const sb = match?.scoreboard;

  return (
    <div className="min-h-screen bg-[#0B1221] text-white">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B1221]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <button
            onClick={() => onNavigate('landing')}
            className="font-display text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Krikbuzz Live
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300" aria-label="Primary navigation">
            <button
              onClick={() => onNavigate('dashboard')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Live Match
            </button>
            <button
              onClick={() => onNavigate('commentary')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Commentary
            </button>
            <button
              onClick={() => onNavigate('predictions')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Predictions
            </button>
            <button
              onClick={() => onNavigate('leaderboard')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Leaderboard
            </button>
            <button
              onClick={() => onNavigate('chat')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Fan Chat
            </button>
            <button
              onClick={() => onNavigate('ask')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ask AI
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#16A34A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15803D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Watch Live
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 bg-gradient-to-br from-[#0B1221] via-[#111B2E] to-[#0B2918]" />
        <img
          src="/src/assets/images/hero_cricket_stadium_1797963781956.jpg"
          alt="Floodlit international cricket stadium at night"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
          className="absolute inset-0 h-full w-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1221] via-[#0B1221]/60 to-[#0B1221]/40" />

        <div className="relative mx-auto max-w-7xl px-6 py-20 lg:py-24">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-7">
              <p className="text-sm font-medium text-[#4ADE80] mb-4">
                Real-Time Match Centre · Simulated Demo Match · Grounded AI
              </p>
              <h1
                className="font-display font-bold tracking-tight text-white leading-[1.02]"
                style={{ fontSize: 'clamp(2.75rem, 5.2vw, 4.75rem)', textWrap: 'balance' }}
              >
                Every delivery, live from the crease to your screen.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300">
                Follow live ball-by-ball scores over native WebSockets, recover missed deliveries seamlessly on
                reconnect, predict upcoming overs for leaderboard points, join moderated fan chat, and ask grounded
                questions directly against the match record.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  onClick={() => onNavigate('dashboard')}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#16A34A] px-6 py-3 text-sm font-semibold text-white hover:bg-[#15803D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Live Match Centre
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                {!isAuthenticated && (
                  <button
                    onClick={() => onNavigate('signup')}
                    className="inline-flex items-center rounded-lg border border-white/25 bg-white/5 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Create Fan Account
                  </button>
                )}
              </div>
              <nav className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-300 md:hidden" aria-label="Quick navigation">
                <button onClick={() => onNavigate('commentary')} className="hover:text-white underline underline-offset-4 cursor-pointer">
                  Commentary
                </button>
                <button onClick={() => onNavigate('predictions')} className="hover:text-white underline underline-offset-4 cursor-pointer">
                  Predictions
                </button>
                <button onClick={() => onNavigate('leaderboard')} className="hover:text-white underline underline-offset-4 cursor-pointer">
                  Leaderboard
                </button>
                <button onClick={() => onNavigate('chat')} className="hover:text-white underline underline-offset-4 cursor-pointer">
                  Fan Chat
                </button>
                <button onClick={() => onNavigate('ask')} className="hover:text-white underline underline-offset-4 cursor-pointer">
                  Ask AI
                </button>
              </nav>
            </div>

            {/* Live Match Snapshot Card */}
            <div className="lg:col-span-5 flex flex-col justify-center">
              <div className="rounded-xl border border-white/15 bg-[#0F192E]/90 p-6 backdrop-blur">
                <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
                  <div className="text-sm text-slate-300">
                    <span className="font-semibold text-white">{match?.title ?? 'Krikbuzz Premier T20'}</span>
                    <span className="mx-2 text-slate-500">·</span>
                    <span>{match?.venue ?? 'Wankhede Stadium'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300 shrink-0">
                    <span className="inline-block h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                    <span>{match?.status === 'completed' ? 'DEMO FINAL' : match?.status === 'innings_break' ? 'DEMO BREAK' : 'DEMO SIM'}</span>
                  </div>
                </div>

                <div className="py-6">
                  <div className="text-sm font-medium text-slate-400">
                    Innings {sb?.currentInnings ?? 1} · {sb?.battingTeam ?? 'Mumbai Mariners'} · Simulated Feed
                  </div>
                  <div className="mt-1 flex items-baseline gap-4">
                    <span className="font-display text-6xl font-bold tracking-tight text-white tabular-nums">
                      {sb ? `${sb.totalRuns}/${sb.totalWickets}` : '—/—'}
                    </span>
                    <span className="font-mono text-lg text-slate-300 tabular-nums">
                      {sb ? `${sb.overs} ov` : '0.0 ov'}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-300">
                    <span>
                      CRR <strong className="font-mono text-white tabular-nums">{sb ? sb.runRate.toFixed(2) : '0.00'}</strong>
                    </span>
                    {sb?.target !== null && sb?.target !== undefined && (
                      <span>
                        Target <strong className="font-mono text-white tabular-nums">{sb.target}</strong>
                      </span>
                    )}
                    <span>
                      vs <strong className="text-white">{sb?.bowlingTeam ?? 'Bengaluru Titans'}</strong>
                    </span>
                  </div>
                </div>

                {/* Recent Balls Strip */}
                <div className="border-t border-white/10 pt-4">
                  <div className="flex items-center justify-between text-xs text-slate-400 mb-2.5">
                    <span>Recent deliveries</span>
                    <span className="font-mono tabular-nums">
                      Stream: {wsStatus === 'live' ? 'Connected' : wsStatus} · {connectedClients} watching
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(sb?.recentBalls.slice(-8) ?? []).map((b) => (
                      <span
                        key={b.seq}
                        className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 font-mono text-xs font-semibold tabular-nums ${formatBallBadgeClass(b.label)}`}
                        title={`Over ${b.overLabel} (seq ${b.seq})`}
                      >
                        {b.label}
                      </span>
                    ))}
                    {(!sb || sb.recentBalls.length === 0) && (
                      <span className="text-xs text-slate-400">Waiting for first delivery...</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column summary strip directly below hero split */}
          <div className="mt-14 grid grid-cols-2 gap-6 border-t border-white/10 pt-8 lg:grid-cols-4">
            <div>
              <div className="font-display text-3xl font-bold text-white tabular-nums">3 sec</div>
              <div className="mt-1 text-sm text-slate-400">Live demo match cadence, server-driven</div>
            </div>
            <div>
              <div className="font-display text-3xl font-bold text-white tabular-nums">Zero-gap</div>
              <div className="mt-1 text-sm text-slate-400">Sequence-ordered reconnect replay over /ws</div>
            </div>
            <div>
              <div className="font-display text-3xl font-bold text-white tabular-nums">10 / 3 / 0</div>
              <div className="mt-1 text-sm text-slate-400">Points for exact, adjacent, or missed over picks</div>
            </div>
            <div>
              <div className="font-display text-3xl font-bold text-white tabular-nums">100% grounded</div>
              <div className="mt-1 text-sm text-slate-400">Ask the Match answers only from stored balls</div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Section on crisp light surface */}
      <section className="bg-[#F4F6F9] text-[#0F172A] py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 items-center">
            <div className="lg:col-span-5">
              <p className="text-sm font-semibold text-[#15803D] mb-2">Built for Live Scale</p>
              <h2 className="font-display text-4xl font-bold tracking-tight text-[#0F172A]" style={{ textWrap: 'balance' }}>
                Four connected modules powering one shared match room.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-600">
                Every score, over, boundary, and wicket is derived from immutable ball records with strictly increasing
                sequence numbers, pushed simultaneously to every connected fan.
              </p>
              <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-[#0B1221]">
                <img
                  src="/src/assets/images/pitch_match_centre_1797963782344.jpg"
                  alt="Cricket pitch and wooden stumps under stadium floodlights"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-64 w-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <button
                onClick={() => onNavigate('dashboard')}
                className="text-left rounded-xl border border-slate-200 bg-white p-6 hover:border-[#16A34A] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs font-semibold text-slate-400">01</span>
                  <Wifi className="h-5 w-5 text-[#15803D]" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">Real-Time WebSocket Feed</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Sub-second delivery broadcasts with automatic reconnect and exact missed-ball replay from your last
                  seen sequence number.
                </p>
              </button>

              <button
                onClick={() => onNavigate('predictions')}
                className="text-left rounded-xl border border-slate-200 bg-white p-6 hover:border-[#16A34A] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs font-semibold text-slate-400">02</span>
                  <Trophy className="h-5 w-5 text-[#15803D]" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">Next-Over Predictions</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Lock in 0–5, 6–10, or 11+ runs before an over starts. Automatic settlement updates the live
                  leaderboard without duplicate awards.
                </p>
              </button>

              <button
                onClick={() => onNavigate('chat')}
                className="text-left rounded-xl border border-slate-200 bg-white p-6 hover:border-[#16A34A] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs font-semibold text-slate-400">03</span>
                  <MessageSquare className="h-5 w-5 text-[#15803D]" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">AI-Moderated Fan Chat</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Live match discussion with rate limiting (5 messages per 10 seconds) and server-side Gemini abuse
                  filtering returning HTTP 422 on blocked text.
                </p>
              </button>

              <button
                onClick={() => onNavigate('ask')}
                className="text-left rounded-xl border border-slate-200 bg-white p-6 hover:border-[#16A34A] transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="font-mono text-xs font-semibold text-slate-400">04</span>
                  <Sparkles className="h-5 w-5 text-[#15803D]" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A]">Commentary & Ask the Match</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Asynchronous Gemini commentary per delivery plus factual Q&amp;A grounded strictly in stored ball
                  records, with graceful rule-based fallback.
                </p>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#0B1221] border-t border-white/10 py-10 text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 sm:flex-row sm:items-center">
          <div>
            <div className="font-display text-xl font-bold text-white">Krikbuzz Live</div>
            <p className="mt-1 text-xs text-slate-400">
              Full-stack real-time cricket match centre · Demo Match ID: demo
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <button onClick={() => onNavigate('dashboard')} className="hover:text-white cursor-pointer">
              Dashboard
            </button>
            <button onClick={() => onNavigate('leaderboard')} className="hover:text-white cursor-pointer">
              Leaderboard
            </button>
            <button onClick={() => onNavigate('admin')} className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin
            </button>
            <button onClick={() => onNavigate(isAuthenticated ? 'profile' : 'login')} className="hover:text-white cursor-pointer">
              {isAuthenticated ? 'Profile' : 'Sign In'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
