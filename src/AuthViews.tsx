import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, LogOut, ShieldCheck, User as UserIcon } from 'lucide-react';
import { apiRequest, ApiError, formatRelativeTime } from '../lib/api';
import type { PredictionRecord, PublicUser, ScreenId } from '../types';

interface AuthFormProps {
  mode: 'login' | 'signup';
  onSuccess: (token: string, user: PublicUser) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function AuthFormView({ mode, onSuccess, onNavigate }: AuthFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isSignup = mode === 'signup';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSignup && name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = isSignup ? '/api/auth/signup' : '/api/auth/login';
      const body = isSignup ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const res = await apiRequest<{ token: string; user: PublicUser }>(endpoint, {
        method: 'POST',
        body,
      });
      onSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-8">
      <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6">
          <p className="text-xs font-semibold text-[#15803D] mb-1">Krikbuzz Live Account</p>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">
            {isSignup ? 'Create your fan account' : 'Sign in to Krikbuzz Live'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {isSignup
              ? 'Join to submit next-over predictions, climb the leaderboard, and chat live.'
              : 'Access your predictions, fan chat, and profile stats.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {isSignup && (
            <div>
              <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Full name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Patel"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                required
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1.5">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
              required
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-11 text-sm text-slate-900 focus:border-[#16A34A] focus:outline-none focus:ring-2 focus:ring-[#16A34A]/20"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A] cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#16A34A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#15803D] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading ? 'Please wait...' : isSignup ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-200 pt-5 text-center text-sm text-slate-600">
          {isSignup ? (
            <>
              Already have an account?{' '}
              <button
                onClick={() => onNavigate('login')}
                className="font-semibold text-[#15803D] hover:underline cursor-pointer"
              >
                Sign in
              </button>
            </>
          ) : (
            <>
              New to Krikbuzz Live?{' '}
              <button
                onClick={() => onNavigate('signup')}
                className="font-semibold text-[#15803D] hover:underline cursor-pointer"
              >
                Create an account
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface ProfileViewProps {
  user: PublicUser | null;
  onLogout: () => void;
  onNavigate: (screen: ScreenId) => void;
}

export function ProfileView({ user, onLogout, onNavigate }: ProfileViewProps) {
  const [stats, setStats] = useState({ totalPredictions: 0, correctPredictions: 0, totalPoints: 0 });
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let mounted = true;
    setLoading(true);
    apiRequest<{ stats: typeof stats; recentPredictions: PredictionRecord[] }>('/api/auth/me')
      .then((res) => {
        if (!mounted) return;
        setStats(res.stats);
        setPredictions(res.recentPredictions);
        setError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load profile stats.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  if (!user) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
        <UserIcon className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
        <h2 className="mt-4 font-display text-2xl font-bold text-[#0F172A]">Sign in to view your profile</h2>
        <p className="mt-2 text-sm text-slate-600">Track your prediction history, points, and account role.</p>
        <div className="mt-6 flex justify-center gap-3">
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
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Account Profile · Role: {user.role === 'admin' ? 'Administrator' : 'Fan'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#0F172A]">{user.name}</h1>
          <p className="text-sm text-slate-600">{user.email}</p>
        </div>
        <div className="flex items-center gap-3">
          {user.role === 'admin' && (
            <button
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
              Admin Console
            </button>
          )}
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Total Points</div>
          <div className="mt-1 font-display text-4xl font-bold text-[#0F172A] tabular-nums">{stats.totalPoints}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Predictions Submitted</div>
          <div className="mt-1 font-display text-4xl font-bold text-[#0F172A] tabular-nums">{stats.totalPredictions}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Exact Over Picks (10 pts)</div>
          <div className="mt-1 font-display text-4xl font-bold text-[#15803D] tabular-nums">{stats.correctPredictions}</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-[#0F172A]">Recent Prediction History</h2>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading predictions...</div>
        ) : predictions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No predictions yet.{' '}
            <button onClick={() => onNavigate('predictions')} className="font-semibold text-[#15803D] hover:underline cursor-pointer">
              Make your first over prediction
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-6 py-3">Innings / Over</th>
                  <th className="px-6 py-3">Your Pick</th>
                  <th className="px-6 py-3">Actual</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Points</th>
                  <th className="px-6 py-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {predictions.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3 font-mono tabular-nums text-slate-900">
                      Inn {p.innings} · Over {p.over}
                    </td>
                    <td className="px-6 py-3 font-medium text-slate-800">{p.bucket} runs</td>
                    <td className="px-6 py-3 font-mono tabular-nums text-slate-600">
                      {p.actualRuns !== null ? `${p.actualRuns} (${p.actualBucket})` : 'Pending'}
                    </td>
                    <td className="px-6 py-3 text-slate-600">{p.status === 'settled' ? 'Settled' : 'Locked / Pending'}</td>
                    <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums text-[#15803D]">
                      {p.points !== null ? `+${p.points}` : '—'}
                    </td>
                    <td className="px-6 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {formatRelativeTime(p.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
