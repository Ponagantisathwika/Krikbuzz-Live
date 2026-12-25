// Keeps the JWT Bearer token strictly in JavaScript memory (never in localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const activeToken = options.token !== undefined ? options.token : authToken;
  if (activeToken) {
    headers['Authorization'] = `Bearer ${activeToken}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const message = data?.error || data?.message || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, data);
  }
  return data as T;
}

export function formatBallBadgeClass(label: string): string {
  if (label.startsWith('W') && label !== 'WD' && !label.endsWith('WD')) {
    return 'bg-[#DC2626] text-white';
  }
  if (label === '6') {
    return 'bg-[#15803D] text-white';
  }
  if (label === '4') {
    return 'bg-[#16A34A] text-white';
  }
  if (label.includes('WD') || label.includes('NB') || label.endsWith('B')) {
    return 'bg-[#D97706] text-white';
  }
  if (label === '0') {
    return 'bg-slate-200 text-slate-700';
  }
  return 'bg-[#0F172A] text-white';
}

export function formatBallBadgeLabel(ball: {
  runs: number;
  extras: number;
  wickets: number;
  extraType: 'none' | 'wide' | 'no_ball' | 'bye' | 'leg_bye';
}): string {
  if (ball.wickets > 0) return 'W';
  if (ball.extraType === 'wide') return 'WD';
  if (ball.extraType === 'no_ball') return 'NB';
  if (ball.extraType === 'bye') return `${ball.extras}B`;
  if (ball.extraType === 'leg_bye') return `${ball.extras}LB`;
  return String(ball.runs);
}

export function formatRelativeTime(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}
