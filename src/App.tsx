import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Home,
  LogIn,
  Menu,
  MessageSquare,
  Radio,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api';
import { useMatchSocket } from './hooks/useMatchSocket';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchInfo,
  PollSummary,
  PredictionRecord,
  PublicUser,
  RuntimeStatus,
  ScreenId,
} from './types';
import { LandingView } from './components/LandingView';
import { AuthFormView, ProfileView } from './components/AuthViews';
import { CommentaryView, LiveDashboardView } from './components/MatchViews';
import { FanChatView, LeaderboardView, PredictionsView } from './components/EngagementViews';
import { AdminDashboardView, AskMatchView } from './components/AiAndAdminViews';

const NAV_ITEMS: Array<{ id: ScreenId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Live Match', icon: Activity },
  { id: 'commentary', label: 'Commentary', icon: Radio },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
  { id: 'admin', label: 'Admin', icon: ShieldCheck },
];

export default function App() {
  const [screen, setScreen] = useState<ScreenId>('landing');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [user, setUser] = useState<PublicUser | null>(null);
  const [match, setMatch] = useState<MatchInfo | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [poll, setPoll] = useState<PollSummary | null>(null);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [wsReady, setWsReady] = useState(false);

  const fetchRuntimeStatus = useCallback(async () => {
    try {
      const s = await apiRequest<RuntimeStatus>('/api/status');
      setStatus(s);
    } catch {
      // Ignore transient status refresh error
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const res = await apiRequest<{ leaderboard: LeaderboardEntry[] }>('/api/matches/demo/leaderboard');
      setLeaderboard(res.leaderboard);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchMyPredictions = useCallback(async (activeToken?: string | null) => {
    try {
      const res = await apiRequest<{ predictions: PredictionRecord[] }>('/api/matches/demo/predictions/me', {
        token: activeToken,
      });
      setMyPredictions(res.predictions);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchPoll = useCallback(async (activeToken?: string | null) => {
    try {
      const res = await apiRequest<{ poll: PollSummary }>('/api/matches/demo/poll', {
        token: activeToken,
      });
      setPoll(res.poll);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchInitialData = useCallback(async () => {
    try {
      setBootError(null);
      const [matchRes, ballRes, lbRes, chatRes, sumRes, pollRes, statRes] = await Promise.all([
        apiRequest<{ matches: MatchInfo[] }>('/api/matches'),
        apiRequest<{ balls: BallRecord[] }>('/api/matches/demo/balls?since=0&limit=300'),
        apiRequest<{ leaderboard: LeaderboardEntry[] }>('/api/matches/demo/leaderboard'),
        apiRequest<{ messages: ChatMessage[] }>('/api/matches/demo/chat'),
        apiRequest<{ summaries: InningsSummary[] }>('/api/matches/demo/summaries'),
        apiRequest<{ poll: PollSummary }>('/api/matches/demo/poll'),
        apiRequest<RuntimeStatus>('/api/status'),
      ]);

      const demoMatch = matchRes.matches.find((m) => m.matchId === 'demo') ?? matchRes.matches[0] ?? null;
      if (demoMatch) setMatch(demoMatch);
      setBalls(ballRes.balls);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);
      setSummaries(sumRes.summaries);
      setPoll(pollRes.poll);
      setStatus(statRes);
      return ballRes.balls;
    } catch {
      setBootError('Unable to reach the Krikbuzz Live server. Check your connection and retry.');
      return [];
    }
  }, []);

  // WebSocket live connection with automatic reconnect & missed-ball replay
  const socket = useMatchSocket({
    matchId: 'demo',
    enabled: wsReady,
    onSync: ({ scoreboard }) => {
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              scoreboard,
              status: scoreboard.status,
              currentInnings: scoreboard.currentInnings,
              currentRound: scoreboard.round,
              battingTeam: scoreboard.battingTeam,
              bowlingTeam: scoreboard.bowlingTeam,
              target: scoreboard.target,
              resultText: scoreboard.resultText,
            }
          : prev
      );
    },
    onBall: (ball, scoreboard) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-400);
      });
      if (scoreboard) {
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                scoreboard,
                status: scoreboard.status,
                currentInnings: scoreboard.currentInnings,
                currentRound: scoreboard.round,
                battingTeam: scoreboard.battingTeam,
                bowlingTeam: scoreboard.bowlingTeam,
                target: scoreboard.target,
                resultText: scoreboard.resultText,
              }
            : prev
        );
      }
    },
    onCommentaryUpdate: (seq, commentary, aiGenerated) => {
      setBalls((prev) =>
        prev.map((b) => (b.seq === seq ? { ...b, commentary, aiGenerated } : b))
      );
    },
    onChat: (msg) => {
      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    },
    onLeaderboard: (lb) => {
      setLeaderboard(lb);
    },
    onInningsSummary: (summary) => {
      setSummaries((prev) => (prev.some((s) => s.id === summary.id) ? prev : [summary, ...prev]));
    },
    onPollUpdate: (publicPoll) => {
      setPoll((prev) => ({
        ...publicPoll,
        userVote: prev && prev.round === publicPoll.round ? prev.userVote : null,
      }));
    },
  });

  useEffect(() => {
    void fetchInitialData()
      .then((loadedBalls) => {
        if (loadedBalls.length > 0) {
          socket.registerKnownSeqs(loadedBalls.map((b) => b.seq));
        }
      })
      .finally(() => {
        setWsReady(true);
      });
  }, [fetchInitialData]);

  const navigate = (target: ScreenId) => {
    setScreen(target);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAuthSuccess = (token: string, nextUser: PublicUser) => {
    setAuthToken(token);
    setUser(nextUser);
    void fetchMyPredictions(token);
    void fetchPoll(token);
    navigate(nextUser.role === 'admin' ? 'admin' : 'dashboard');
  };

  const handleLogout = () => {
    void apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAuthToken(null);
    setUser(null);
    setMyPredictions([]);
    setPoll((prev) => (prev ? { ...prev, userVote: null } : prev));
    navigate('landing');
  };

  const handleManualSync = async () => {
    const last = balls.reduce((m, b) => Math.max(m, b.seq), 0);
    try {
      const [ballRes, matchRes, sumRes] = await Promise.all([
        apiRequest<{ balls: BallRecord[] }>(`/api/matches/demo/balls?since=${last}`),
        apiRequest<{ matches: MatchInfo[] }>('/api/matches'),
        apiRequest<{ summaries: InningsSummary[] }>('/api/matches/demo/summaries'),
      ]);
      const demoMatch = matchRes.matches.find((m) => m.matchId === 'demo') ?? matchRes.matches[0] ?? null;
      if (demoMatch) setMatch(demoMatch);
      setSummaries(sumRes.summaries);
      if (ballRes.balls.length > 0) {
        setBalls((prev) => {
          const map = new Map(prev.map((b) => [b.seq, b]));
          ballRes.balls.forEach((b) => map.set(b.seq, b));
          return Array.from(map.values()).sort((a, b) => a.seq - b.seq).slice(-400);
        });
        socket.registerKnownSeqs(ballRes.balls.map((b) => b.seq));
      }
      void fetchLeaderboard();
      void fetchPoll();
      socket.reconnect();
    } catch {
      socket.reconnect();
    }
  };

  if (screen === 'landing') {
    return (
      <LandingView
        match={match}
        wsStatus={socket.status}
        connectedClients={socket.connectedClients}
        onNavigate={navigate}
        isAuthenticated={Boolean(user)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] flex">
      {/* Desktop Sidebar Rail */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#0B1221] text-white border-r border-white/10 sticky top-0 h-screen">
        <div className="px-6 py-5 border-b border-white/10">
          <button
            onClick={() => navigate('landing')}
            className="font-display text-2xl font-bold tracking-tight text-white cursor-pointer"
          >
            Krikbuzz Live
          </button>
          <p className="mt-1 text-xs text-slate-400">Match ID: demo</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Main navigation">
          <button
            onClick={() => navigate('landing')}
            className="w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Home</span>
          </button>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'bg-[#16A34A] text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-2">
          {user ? (
            <button
              onClick={() => navigate('profile')}
              className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                screen === 'profile' ? 'bg-white/15 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <UserIcon className="h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
              <div className="min-w-0">
                <div className="truncate font-semibold">{user.name}</div>
                <div className="text-[11px] text-slate-400">{user.role === 'admin' ? 'Administrator' : 'Fan account'}</div>
              </div>
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => navigate('login')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Sign In
              </button>
              <button
                onClick={() => navigate('signup')}
                className="flex-1 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#15803D] cursor-pointer"
              >
                Sign Up
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#0B1221] text-white h-full shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <span className="font-display text-2xl font-bold text-white">Krikbuzz Live</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              <button
                onClick={() => navigate('landing')}
                className="w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                Home
              </button>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = screen === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium cursor-pointer ${
                      active ? 'bg-[#16A34A] text-white' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-white/10 p-4">
              {user ? (
                <button
                  onClick={() => navigate('profile')}
                  className="w-full rounded-lg bg-white/10 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
                >
                  {user.name} ({user.role})
                </button>
              ) : (
                <div className="flex gap-2">
                  <button
                    onClick={() => navigate('login')}
                    className="flex-1 rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Sign In
                  </button>
                  <button
                    onClick={() => navigate('signup')}
                    className="flex-1 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Sign Up
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Workspace Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg p-2 text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="truncate text-sm font-semibold text-[#0F172A]">
              {match?.scoreboard
                ? `${match.scoreboard.battingTeam} ${match.scoreboard.totalRuns}/${match.scoreboard.totalWickets} (${match.scoreboard.overs})`
                : 'Krikbuzz Live Match Centre'}
              <span className="ml-2 hidden sm:inline font-mono text-[11px] font-medium text-amber-700">
                Simulated Demo Feed
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs">
            <span className="hidden sm:inline text-slate-500 font-mono tabular-nums">
              {socket.status === 'live' ? 'WS Live' : `WS ${socket.status}`} · {socket.connectedClients} online
            </span>
            {user ? (
              <button
                onClick={() => navigate('profile')}
                className="font-semibold text-[#0F172A] hover:text-[#15803D] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {user.name}
              </button>
            ) : (
              <button
                onClick={() => navigate('login')}
                className="rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
          {bootError && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <span>{bootError}</span>
              <button
                onClick={() =>
                  void fetchInitialData().then((loaded) => {
                    if (loaded.length > 0) {
                      socket.registerKnownSeqs(loaded.map((b) => b.seq));
                    }
                    setWsReady(true);
                    socket.reconnect();
                  })
                }
                className="rounded-md border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer whitespace-nowrap shrink-0"
              >
                Retry Connection
              </button>
            </div>
          )}

          {screen === 'dashboard' && (
            <LiveDashboardView
              match={match}
              balls={balls}
              leaderboard={leaderboard}
              chatMessages={chatMessages}
              summaries={summaries}
              myPredictions={myPredictions}
              wsStatus={socket.status}
              lastSeq={socket.lastSeq}
              replayCount={socket.replayCount}
              connectedClients={socket.connectedClients}
              onReconnect={socket.reconnect}
              onNavigate={navigate}
            />
          )}

          {screen === 'commentary' && (
            <CommentaryView match={match} balls={balls} onRefresh={() => void handleManualSync()} />
          )}

          {screen === 'predictions' && (
            <PredictionsView
              match={match}
              user={user}
              myPredictions={myPredictions}
              poll={poll}
              onPollUpdated={setPoll}
              onPredictionCreated={(pred) => setMyPredictions((prev) => [pred, ...prev])}
              onNavigate={navigate}
            />
          )}

          {screen === 'leaderboard' && (
            <LeaderboardView
              leaderboard={leaderboard}
              currentUser={user}
              onRefresh={() => void fetchLeaderboard()}
            />
          )}

          {screen === 'chat' && (
            <FanChatView
              messages={chatMessages}
              user={user}
              connectedClients={socket.connectedClients}
              onMessageSent={(msg) => setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))}
              onNavigate={navigate}
            />
          )}

          {screen === 'ask' && (
            <AskMatchView
              match={match}
              summaries={summaries}
              user={user}
              status={status}
              onSummaryCreated={(summary) =>
                setSummaries((prev) => (prev.some((s) => s.id === summary.id) ? prev : [summary, ...prev]))
              }
            />
          )}

          {screen === 'admin' && (
            <AdminDashboardView
              user={user}
              status={status}
              balls={balls}
              onAuthSuccess={handleAuthSuccess}
              onStatusRefresh={() => void fetchRuntimeStatus()}
              onMatchUpdated={(updated) =>
                setMatch((prev) => (prev ? { ...prev, title: updated.title, venue: updated.venue } : prev))
              }
              onNavigate={navigate}
            />
          )}

          {screen === 'profile' && <ProfileView user={user} onLogout={handleLogout} onNavigate={navigate} />}

          {screen === 'login' && (
            <AuthFormView mode="login" onSuccess={handleAuthSuccess} onNavigate={navigate} />
          )}

          {screen === 'signup' && (
            <AuthFormView mode="signup" onSuccess={handleAuthSuccess} onNavigate={navigate} />
          )}
        </main>
      </div>
    </div>
  );
}
