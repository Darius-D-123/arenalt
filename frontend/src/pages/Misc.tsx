import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, downloadExport, qs, type Game } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, ErrorBox, fmtDate, Highlight, Loading, money, ROLE_LT, STATUS_LT, useAction, useFetch } from '../components/ui';

// ------------------------------------------------------------------ Lyderių lentelės
interface LeaderRow {
  rank: number;
  score: number;
  team?: { _id: string; name: string; tag: string; slug: string; stats: { matchesWon: number; tournamentsWon: number } };
  player?: { _id: string; username: string; firstName: string; lastName: string; stats: { matchesWon: number; tournamentsWon: number } };
}

export function Leaderboards() {
  const games = useFetch<Game[]>('/games');
  const [game, setGame] = useState('');
  const [type, setType] = useState<'teams' | 'players'>('teams');
  const slug = game || games.data?.[0]?.slug;
  const lb = useFetch<{ items: LeaderRow[] }>(slug ? `/leaderboards/${slug}?type=${type}&limit=25` : null);

  return (
    <div className="stack">
      <h1>Lyderių lentelės</h1>
      <p className="muted small">Laimėtas mačas – 3 taškai, laimėtas turnyras – +10 (Redis sorted set).</p>
      <div className="filters">
        <select value={slug ?? ''} onChange={(e) => setGame(e.target.value)}>
          {games.data?.map((g) => (
            <option key={g._id} value={g.slug}>
              {g.name}
            </option>
          ))}
        </select>
        <div className="tabs inline">
          <button className={type === 'teams' ? 'active' : ''} onClick={() => setType('teams')}>Komandos</button>
          <button className={type === 'players' ? 'active' : ''} onClick={() => setType('players')}>Žaidėjai</button>
        </div>
      </div>
      <Card>
        {lb.loading ? (
          <Loading />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>{type === 'teams' ? 'Komanda' : 'Žaidėjas'}</th>
                <th>Laimėti mačai</th>
                <th>Laimėti turnyrai</th>
                <th>Taškai</th>
              </tr>
            </thead>
            <tbody>
              {lb.data?.items.map((r) => (
                <tr key={r.rank}>
                  <td className={r.rank <= 3 ? `medal m${r.rank}` : ''}>{r.rank}</td>
                  <td>
                    {r.team ? (
                      <Link to={`/teams/${r.team.slug}`}>
                        {r.team.name} <span className="muted">[{r.team.tag}]</span>
                      </Link>
                    ) : (
                      <Link to={`/u/${r.player!.username}`}>
                        {r.player!.username} <span className="muted small">{r.player!.firstName} {r.player!.lastName}</span>
                      </Link>
                    )}
                  </td>
                  <td>{(r.team ?? r.player)!.stats.matchesWon}</td>
                  <td>{(r.team ?? r.player)!.stats.tournamentsWon}</td>
                  <td>
                    <b>{r.score}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {lb.data?.items.length === 0 && <p className="muted">Dar nėra rezultatų.</p>}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Paieška
interface Hit {
  _id: string;
  name: string;
  slug?: string;
  tag?: string;
  gameName?: string;
  status?: string;
  description?: string;
  fullName?: string;
  teams?: string[];
  members?: string[];
  prizePool?: number;
  startsAt?: string;
  highlight?: Record<string, string[]>;
}
interface Block {
  total: number;
  items: Hit[];
  facets: Record<string, { key: string; count: number }[]>;
}

function HitList({ type, block }: { type: 'tournaments' | 'teams' | 'players'; block: Block }) {
  if (!block.items.length) return <p className="muted">Nieko nerasta.</p>;
  return (
    <ul className="hits">
      {block.items.map((h) => (
        <li key={h._id}>
          {type === 'tournaments' && (
            <>
              <Link to={`/tournaments/${h.slug}`}><Highlight html={h.highlight?.name} fallback={h.name} /></Link>{' '}
              {h.status && <Badge status={h.status} />} <span className="muted small">{h.gameName} · {fmtDate(h.startsAt)} · {money(h.prizePool)}</span>
              {h.highlight?.description && <p className="small muted"><Highlight html={h.highlight.description} fallback="" /></p>}
            </>
          )}
          {type === 'teams' && (
            <>
              <Link to={`/teams/${h.slug}`}><Highlight html={h.highlight?.name} fallback={h.name} /></Link> <span className="muted">[{h.tag}]</span>{' '}
              <span className="muted small">{h.gameName} · nariai: <Highlight html={h.highlight?.members} fallback={(h.members ?? []).join(', ')} /></span>
            </>
          )}
          {type === 'players' && (
            <>
              <Link to={`/u/${h.name}`}><Highlight html={h.highlight?.name} fallback={h.name} /></Link> <span className="muted small">{h.fullName} · {(h.teams ?? []).join(', ')}</span>
              {h.highlight?.bio && <p className="small muted"><Highlight html={h.highlight.bio} fallback="" /></p>}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const type = (params.get('type') ?? 'all') as 'all' | 'tournaments' | 'teams' | 'players';
  const [input, setInput] = useState(q);
  useEffect(() => setInput(q), [q]);
  const res = useFetch<Record<string, unknown>>(`/search${qs({ q, type, limit: type === 'all' ? 5 : 20 })}`);
  const data = res.data;
  const go = (next: Record<string, string>) => setParams({ q, type, ...next });

  return (
    <div className="stack">
      <h1>Paieška</h1>
      <form className="row" onSubmit={(e) => { e.preventDefault(); go({ q: input }); }}>
        <input className="grow" value={input} onChange={(e) => setInput(e.target.value)} placeholder="pvz. zalgiris turnyras, vilkai, CS2…" />
        <button type="submit">Ieškoti</button>
      </form>
      <div className="tabs">
        {(['all', 'tournaments', 'teams', 'players'] as const).map((t) => (
          <button key={t} className={type === t ? 'active' : ''} onClick={() => go({ type: t })}>
            {{ all: 'Visi', tournaments: 'Turnyrai', teams: 'Komandos', players: 'Žaidėjai' }[t]}
          </button>
        ))}
      </div>
      {res.loading && <Loading />}
      <ErrorBox message={res.error} />
      {data && type === 'all' && (
        <div className="stack">
          {(['tournaments', 'teams', 'players'] as const).map((k) => (
            <Card key={k} title={`${{ tournaments: 'Turnyrai', teams: 'Komandos', players: 'Žaidėjai' }[k]} (${(data[k] as Block).total})`} actions={<button className="link" onClick={() => go({ type: k })}>visi →</button>}>
              <HitList type={k} block={data[k] as Block} />
            </Card>
          ))}
        </div>
      )}
      {data && type !== 'all' && (
        <div className="two-col wide-left">
          <Card title={`Rasta: ${(data as unknown as Block).total}`}>
            <HitList type={type} block={data as unknown as Block} />
          </Card>
          <Card title="Pasiskirstymas">
            {Object.entries((data as unknown as Block).facets ?? {}).map(([name, buckets]) => (
              <div key={name} className="facet">
                <b>{{ games: 'Žaidimai', statuses: 'Būsenos', regions: 'Regionai', countries: 'Šalys' }[name] ?? name}</b>
                {buckets.map((b) => (
                  <div key={b.key} className="row between small">
                    <span>{STATUS_LT[b.key] ?? b.key}</span>
                    <span className="muted">{b.count}</span>
                  </div>
                ))}
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Pranešimai
interface Notif {
  _id: string;
  title: string;
  body: string;
  link: string;
  isRead: boolean;
  createdAt: string;
}

export function Notifications() {
  const n = useFetch<{ items: Notif[]; unread: number }>('/me/notifications?limit=50');
  const navigate = useNavigate();
  const open = async (x: Notif) => {
    if (!x.isRead) await api.post('/me/notifications/read', { ids: [x._id] });
    if (x.link) navigate(x.link);
    else await n.reload();
  };
  return (
    <div className="stack">
      <div className="page-head">
        <h1>Pranešimai</h1>
        <button className="secondary" onClick={async () => { await api.post('/me/notifications/read', {}); await n.reload(); }}>
          Pažymėti visus perskaitytais
        </button>
      </div>
      <Card>
        {n.data?.items.length === 0 && <p className="muted">Pranešimų nėra.</p>}
        <ul className="notifs">
          {n.data?.items.map((x) => (
            <li key={x._id} className={x.isRead ? '' : 'unread'} onClick={() => open(x)}>
              <b>{x.title}</b>
              {x.body && <span className="muted"> – {x.body}</span>}
              <div className="muted small">{fmtDate(x.createdAt)}</div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ Profiliai
interface PublicProfile {
  _id: string;
  username: string;
  firstName: string;
  lastName: string;
  country: string;
  bio: string;
  gameAccounts: { game: { name: string }; nickname: string; rank: string }[];
  stats: { matchesPlayed: number; matchesWon: number; tournamentsPlayed: number; tournamentsWon: number };
  teams: { _id: string; name: string; tag: string; slug: string; game: { name: string }; role: string }[];
  createdAt: string;
}

export function UserPage() {
  const { username } = useParams();
  const p = useFetch<PublicProfile>(`/users/${username}`);
  if (p.loading && !p.data) return <Loading />;
  if (p.error) return <ErrorBox message={p.error} />;
  const u = p.data!;
  return (
    <div className="stack">
      <section className="card">
        <h1>{u.username}</h1>
        <p className="muted">
          {u.firstName} {u.lastName} · {u.country} · narys nuo {new Date(u.createdAt).toLocaleDateString('lt-LT')}
        </p>
        <p>{u.bio}</p>
        <div className="stat-grid">
          <div className="stat"><b>{u.stats.matchesWon}/{u.stats.matchesPlayed}</b><span>mačai</span></div>
          <div className="stat"><b>{u.stats.tournamentsWon}/{u.stats.tournamentsPlayed}</b><span>turnyrai</span></div>
        </div>
      </section>
      <div className="two-col">
        <Card title="Komandos">
          {u.teams.map((t) => (
            <div key={t._id} className="row between">
              <Link to={`/teams/${t.slug}`}>{t.name} [{t.tag}]</Link>
              <span className="muted small">{t.game.name} · {ROLE_LT[t.role]}</span>
            </div>
          ))}
        </Card>
        <Card title="Žaidimų paskyros">
          {u.gameAccounts.map((a) => (
            <div key={a.game.name} className="row between">
              <span>{a.game.name}</span>
              <span>{a.nickname} <span className="muted small">{a.rank}</span></span>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

interface MyInvitation {
  _id: string;
  type: 'invite' | 'request';
  team: { name: string; tag: string; slug: string; game: { name: string } };
  message: string;
}

export function Me() {
  const { user, reload } = useAuth();
  const games = useFetch<Game[]>('/games');
  const inv = useFetch<MyInvitation[]>('/me/invitations');
  const mine = useFetch<{ managed: { _id: string; name: string; slug: string; status: string; startsAt: string }[]; participating: { _id: string; status: string; tournament: { name: string; slug: string; status: string }; team: { name: string } }[] }>('/me/tournaments');
  const follows = useFetch<{ tournaments: { _id: string; name: string; slug: string; status: string }[]; teams: { _id: string; name: string; slug: string }[] }>('/me/follows');
  const act = useAction();
  const [profile, setProfile] = useState({ firstName: '', lastName: '', bio: '' });
  const [accounts, setAccounts] = useState<{ gameId: string; nickname: string; rank: string }[]>([]);

  useEffect(() => {
    if (!user) return;
    setProfile({ firstName: user.firstName, lastName: user.lastName, bio: user.bio });
    setAccounts(user.gameAccounts.map((a) => ({ gameId: a.game._id, nickname: a.nickname, rank: a.rank })));
  }, [user]);

  if (!user) return <p>Prisijunkite.</p>;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Mano profilis – {user.username}</h1>
        <button className="secondary" onClick={() => act.run(downloadExport)}>⬇ Atsisiųsti mano duomenis (ZIP)</button>
      </div>
      <ErrorBox message={act.error} />

      {inv.data && inv.data.length > 0 && (
        <Card title="✉ Kvietimai ir prašymai">
          {inv.data.map((i) => (
            <div key={i._id} className="row between">
              <span>
                {i.type === 'invite' ? 'Kvietimas į' : 'Jūsų prašymas į'} <Link to={`/teams/${i.team.slug}`}>{i.team.name} [{i.team.tag}]</Link>{' '}
                <span className="muted small">{i.team.game.name} {i.message}</span>
              </span>
              {i.type === 'invite' ? (
                <span>
                  <button className="small" onClick={() => act.run(async () => { await api.post(`/invitations/${i._id}/accept`); await inv.reload(); await reload(); })}>Priimti</button>{' '}
                  <button className="small secondary" onClick={() => act.run(async () => { await api.post(`/invitations/${i._id}/decline`); await inv.reload(); })}>Atmesti</button>
                </span>
              ) : (
                <button className="link small" onClick={() => act.run(async () => { await api.post(`/invitations/${i._id}/cancel`); await inv.reload(); })}>atšaukti</button>
              )}
            </div>
          ))}
        </Card>
      )}

      <div className="two-col">
        <Card title="Profilis">
          <div className="form">
            <div className="row">
              <label>Vardas<input value={profile.firstName} onChange={(e) => setProfile({ ...profile, firstName: e.target.value })} /></label>
              <label>Pavardė<input value={profile.lastName} onChange={(e) => setProfile({ ...profile, lastName: e.target.value })} /></label>
            </div>
            <label>Apie mane<textarea rows={3} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} /></label>
            <button onClick={() => act.run(async () => { await api.patch('/users/me', profile); await reload(); })}>Išsaugoti</button>
          </div>
          <h4>Žaidimų paskyros</h4>
          {accounts.map((a, i) => (
            <div className="row" key={i}>
              <select value={a.gameId} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, gameId: e.target.value } : x)))}>
                {games.data?.map((g) => <option key={g._id} value={g._id}>{g.name}</option>)}
              </select>
              <input placeholder="slapyvardis žaidime" value={a.nickname} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, nickname: e.target.value } : x)))} />
              <input placeholder="rangas" value={a.rank} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, rank: e.target.value } : x)))} />
              <button className="link danger" onClick={() => setAccounts(accounts.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <div className="row">
            <button className="secondary" onClick={() => setAccounts([...accounts, { gameId: games.data?.[0]?._id ?? '', nickname: '', rank: '' }])}>+ Paskyra</button>
            <button onClick={() => act.run(async () => { await api.put('/users/me/game-accounts', { accounts }); await reload(); })}>Išsaugoti paskyras</button>
          </div>
        </Card>
        <div className="stack">
          <Card title="Mano komandos" actions={<Link to="/teams/new" className="link">+ nauja</Link>}>
            {user.teams.map((t) => (
              <div key={t._id} className="row between">
                <Link to={`/teams/${t.slug}`}>{t.name} [{t.tag}]</Link>
                <span className="muted small">{t.game.name} · {ROLE_LT[t.members.find((m) => m.user === user._id)?.role ?? 'player']}</span>
              </div>
            ))}
            {user.teams.length === 0 && <p className="muted">Dar neturite komandos.</p>}
          </Card>
          <Card title="Mano turnyrai">
            {mine.data?.managed.map((t) => (
              <div key={t._id} className="row between">
                <Link to={`/tournaments/${t.slug}`}>{t.name}</Link>
                <span><span className="muted small">organizuoju</span> <Badge status={t.status} /></span>
              </div>
            ))}
            {mine.data?.participating.map((r) => (
              <div key={r._id} className="row between">
                <Link to={`/tournaments/${r.tournament.slug}`}>{r.tournament.name}</Link>
                <span><span className="muted small">{r.team.name}</span> <Badge status={r.tournament.status} /></span>
              </div>
            ))}
          </Card>
          <Card title="Sekami">
            {follows.data?.tournaments.map((t) => (
              <div key={t._id}><Link to={`/tournaments/${t.slug}`}>🏆 {t.name}</Link></div>
            ))}
            {follows.data?.teams.map((t) => (
              <div key={t._id}><Link to={`/teams/${t.slug}`}>👥 {t.name}</Link></div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
