import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, tokens, type Me } from './api';

interface AuthState {
  user: Me | null;
  loading: boolean;
  login: (login: string, password: string) => Promise<void>;
  register: (data: Record<string, unknown>) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.access) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      setUser(await api.get<Me>('/users/me'));
    } catch {
      tokens.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Analitika: kas 60 s siunčiamas „heartbeat“, kol skirtukas matomas
  useEffect(() => {
    if (!user) return;
    const beat = () => {
      if (document.visibilityState === 'visible') void api.post('/events/heartbeat').catch(() => undefined);
    };
    const id = setInterval(beat, 60_000);
    return () => clearInterval(id);
  }, [user]);

  const login = async (login: string, password: string) => {
    const d = await api.post<{ accessToken: string; refreshToken: string }>('/auth/login', { login, password });
    tokens.set(d.accessToken, d.refreshToken);
    await reload();
  };

  const register = async (data: Record<string, unknown>) => {
    const d = await api.post<{ accessToken: string; refreshToken: string }>('/auth/register', data);
    tokens.set(d.accessToken, d.refreshToken);
    await reload();
  };

  const logout = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    tokens.clear();
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, loading, login, register, logout, reload }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
