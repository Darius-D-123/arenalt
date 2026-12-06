import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';

interface Suggestion {
  type: 'tournaments' | 'teams' | 'players';
  _id: string;
  name: string;
  slug?: string;
  tag?: string;
  gameName?: string;
}

const linkFor = (s: Suggestion) =>
  s.type === 'tournaments' ? `/tournaments/${s.slug}` : s.type === 'teams' ? `/teams/${s.slug}` : `/u/${s.name}`;

const TYPE_LT = { tournaments: 'Turnyras', teams: 'Komanda', players: 'Žaidėjas' };

function SearchBox() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const timer = useRef<number>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setItems([]);
      return;
    }
    // Automatinis užbaigimas (Elasticsearch search_as_you_type), užklausa po 200 ms pauzės
    timer.current = window.setTimeout(() => {
      api
        .get<Suggestion[]>(`/search/suggest${qs({ q: q.trim() })}`)
        .then(setItems)
        .catch(() => setItems([]));
    }, 200);
  }, [q]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setOpen(false);
    navigate(`/search${qs({ q })}`);
  };

  return (
    <form className="searchbox" onSubmit={submit}>
      <input
        value={q}
        placeholder="Ieškoti turnyrų, komandų, žaidėjų…"
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onFocus={() => setOpen(true)}
      />
      {open && items.length > 0 && (
        <ul className="suggest">
          {items.map((s) => (
            <li key={s._id}>
              <Link to={linkFor(s)} onClick={() => setOpen(false)}>
                <span className="muted small">{TYPE_LT[s.type]}</span> {s.name}
                {s.tag ? ` [${s.tag}]` : ''}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const [unread, setUnread] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  // Analitika: puslapio peržiūra kiekvieną kartą pasikeitus maršrutui
  useEffect(() => {
    void api.post('/events/page-view', { path: location.pathname }).catch(() => undefined);
  }, [location.pathname]);

  useEffect(() => {
    if (!user) return;
    const load = () =>
      api
        .get<{ unread: number }>('/me/notifications?limit=1')
        .then((d) => setUnread(d.unread))
        .catch(() => undefined);
    void load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [user, location.pathname]);

  return (
    <>
      <header className="topbar">
        <Link to="/" className="logo">
          Arena<span>LT</span>
        </Link>
        <nav>
          <NavLink to="/tournaments">Turnyrai</NavLink>
          <NavLink to="/teams">Komandos</NavLink>
          <NavLink to="/leaderboards">Lyderiai</NavLink>
          {user?.role === 'admin' && <NavLink to="/reports">Raportai</NavLink>}
        </nav>
        <SearchBox />
        <div className="userbox">
          {user ? (
            <>
              <NavLink to="/notifications" className="bell" title="Pranešimai">
                🔔{unread > 0 && <span className="count">{unread}</span>}
              </NavLink>
              <NavLink to="/me">{user.username}</NavLink>
              <button
                className="link"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                Atsijungti
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login">Prisijungti</NavLink>
              <NavLink to="/register" className="btn small">
                Registruotis
              </NavLink>
            </>
          )}
        </div>
      </header>
      <main className="container">
        <Outlet />
      </main>
      <footer className="footer muted small">ArenaLT · e-sporto turnyrų platforma · MongoDB · Redis · ClickHouse · Elasticsearch</footer>
    </>
  );
}
