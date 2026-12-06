/**
 * API klientas: visi kreipiniai į backend REST API (/api/v1).
 * Prieigos raktas saugomas localStorage; gavus 401 vieną kartą bandoma atnaujinti raktą.
 */
const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

const tokens = {
  get access() {
    return localStorage.getItem('accessToken');
  },
  get refresh() {
    return localStorage.getItem('refreshToken');
  },
  set(access: string, refresh: string) {
    localStorage.setItem('accessToken', access);
    localStorage.setItem('refreshToken', refresh);
  },
  clear() {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
  },
};
export { tokens };

let refreshing: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (!tokens.refresh) return false;
  refreshing ??= fetch(`${BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: tokens.refresh }),
  })
    .then(async (r) => {
      if (!r.ok) {
        tokens.clear();
        return false;
      }
      const d = await r.json();
      tokens.set(d.accessToken, d.refreshToken);
      return true;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && retry && tokens.refresh) {
    if (await tryRefresh()) return request<T>(method, path, body, false);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.message ?? `Klaida ${res.status}`, data?.error?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
};

/** ZIP archyvo atsisiuntimas (reikia Authorization antraštės, todėl per fetch + blob) */
export async function downloadExport() {
  const res = await fetch(`${BASE}/me/export`, { headers: { Authorization: `Bearer ${tokens.access}` } });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiError(res.status, d?.error?.message ?? 'Nepavyko atsisiųsti');
  }
  const blob = await res.blob();
  const name = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/)?.[1] ?? 'arenalt.zip';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
}

// ---- tipai (tik tai, ką naudoja sąsaja)
export interface Ref {
  _id: string;
  name: string;
  slug: string;
  tag?: string;
}
export interface UserLite {
  _id: string;
  username: string;
  firstName?: string;
  lastName?: string;
}
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}
export interface Game {
  _id: string;
  name: string;
  slug: string;
  genre: string;
  teamSize: number;
  maxSubstitutes: number;
}
export interface Tournament {
  _id: string;
  name: string;
  slug: string;
  game: Ref;
  organizer: UserLite;
  moderators: UserLite[];
  description: string;
  rules: string;
  region: string;
  bestOf: number;
  finalBestOf: number;
  maxTeams: number;
  visibility: 'public' | 'private';
  inviteCode?: string;
  requiresApproval: boolean;
  commentPolicy: 'everyone' | 'participants' | 'nobody';
  status: string;
  startsAt: string;
  registrationClosesAt?: string;
  location?: { type: string; venue?: string; city?: string };
  prizes: { place: number; amount: number; currency: string }[];
  prizePoolTotal?: number;
  tags: string[];
  counters: { registeredTeams: number; followers: number; comments: number; views: number };
  winner?: Ref | null;
  standings?: { team: Ref; place: number }[];
}
export interface Match {
  _id: string;
  round: number;
  position: number;
  label: string;
  teamA: (Ref & { captain?: string }) | null;
  teamB: (Ref & { captain?: string }) | null;
  scoreA: number;
  scoreB: number;
  winner: Ref | null;
  status: 'pending' | 'ready' | 'disputed' | 'completed';
  isBye: boolean;
  bestOf: number;
  scheduledAt?: string;
}
export interface Me {
  _id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'user' | 'admin';
  bio: string;
  country: string;
  birthYear: number;
  gameAccounts: { game: Ref; nickname: string; rank: string }[];
  stats: { matchesPlayed: number; matchesWon: number; tournamentsPlayed: number; tournamentsWon: number };
  teams: (Ref & { game: Ref; captain: string; members: { user: string; role: string }[] })[];
}
