import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';

/** Duomenų įkėlimas iš API su būsena (loading / error) ir galimybe perkrauti */
export function useFetch<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(path));

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    setError('');
    try {
      setData(await api.get<T>(path));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

/** Veiksmo mygtukui: vykdo funkciją, rodo klaidą */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

export const STATUS_LT: Record<string, string> = {
  draft: 'Juodraštis',
  registration_open: 'Registracija',
  registration_closed: 'Registracija uždaryta',
  in_progress: 'Vyksta',
  completed: 'Baigtas',
  cancelled: 'Atšauktas',
  pending: 'Laukiama',
  ready: 'Paruoštas',
  disputed: 'Ginčas',
  approved: 'Patvirtinta',
  rejected: 'Atmesta',
  withdrawn: 'Atšaukta',
};

export const ROLE_LT: Record<string, string> = {
  captain: 'Kapitonas',
  player: 'Žaidėjas',
  substitute: 'Atsarginis',
  coach: 'Treneris',
};

export const POLICY_LT: Record<string, string> = {
  everyone: 'Visi',
  participants: 'Tik dalyviai',
  nobody: 'Niekas',
};

export function Badge({ status }: { status: string }) {
  return <span className={`badge badge-${status}`}>{STATUS_LT[status] ?? status}</span>;
}

export function Loading() {
  return <p className="muted">Kraunama…</p>;
}

export function ErrorBox({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="error">{message}</p>;
}

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {title && <h3>{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ←
      </button>
      <span>
        {page} / {pages}
      </span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)}>
        →
      </button>
    </div>
  );
}

export const fmtDate = (d?: string) =>
  d ? new Date(d).toLocaleString('lt-LT', { dateStyle: 'medium', timeStyle: 'short' }) : '–';

export const fmtDay = (d?: string) => (d ? new Date(d).toLocaleDateString('lt-LT') : '–');

export const money = (n?: number) => `${(n ?? 0).toLocaleString('lt-LT')} €`;

/** Paryškinti paieškos atitikmenys (<mark>) iš Elasticsearch */
export function Highlight({ html, fallback }: { html?: string[]; fallback: string }) {
  if (!html?.length) return <>{fallback}</>;
  return <span dangerouslySetInnerHTML={{ __html: html[0] }} />;
}
