import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs, type Game, type Match, type Paged, type Ref } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, ErrorBox, fmtDay, Loading, Pager, ROLE_LT, useAction, useFetch } from '../components/ui';

interface TeamListItem extends Ref {
  game: Ref;
  region: string;
  isRecruiting: boolean;
  membersCount: number;
  stats: { matchesWon: number; tournamentsWon: number };
}

export default function Teams() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const game = params.get('game') ?? '';
  const recruiting = params.get('recruiting') ?? '';
  const page = Number(params.get('page') ?? 1);
  const games = useFetch<Game[]>('/games');
  const list = useFetch<Paged<TeamListItem>>(`/teams${qs({ game, recruiting, page, limit: 20 })}`);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('page');
    setParams(next);
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Komandos</h1>
        {user && (
          <Link to="/teams/new" className="btn">
            + Nauja komanda
          </Link>
        )}
      </div>
      <div className="filters">
        <select value={game} onChange={(e) => set('game', e.target.value)}>
          <option value="">Visi žaidimai</option>
          {games.data?.map((g) => (
            <option key={g._id} value={g.slug}>
              {g.name}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={recruiting === 'true'} onChange={(e) => set('recruiting', e.target.checked ? 'true' : '')} /> Ieško narių
        </label>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Komanda</th>
            <th>Žaidimas</th>
            <th>Regionas</th>
            <th>Nariai</th>
            <th>Laimėti mačai</th>
            <th>Laimėti turnyrai</th>
          </tr>
        </thead>
        <tbody>
          {list.data?.items.map((t) => (
            <tr key={t._id}>
              <td>
                <Link to={`/teams/${t.slug}`}>{t.name}</Link> <span className="muted">[{t.tag}]</span>{' '}
                {t.isRecruiting && <span className="badge badge-registration_open">ieško narių</span>}
              </td>
              <td>{t.game?.name}</td>
              <td>{t.region}</td>
              <td>{t.membersCount}</td>
              <td>{t.stats.matchesWon}</td>
              <td>{t.stats.tournamentsWon}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.data && <Pager page={page} pages={list.data.pages} onPage={(p) => set('page', String(p))} />}
    </div>
  );
}

export function TeamNew() {
  const navigate = useNavigate();
  const games = useFetch<Game[]>('/games');
  const act = useAction();
  const [f, setF] = useState({ name: '', tag: '', gameId: '', description: '', region: 'LT' });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let slug = '';
    const ok = await act.run(async () => {
      const t = await api.post<Ref>('/teams', { ...f, gameId: f.gameId || games.data?.[0]?._id });
      slug = t.slug;
    });
    if (ok) navigate(`/teams/${slug}`);
  };

  return (
    <form className="card form narrow" onSubmit={submit}>
      <h2>Nauja komanda</h2>
      <label>
        Pavadinimas
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      </label>
      <div className="row">
        <label>
          Žyma (2–5 simb.)
          <input value={f.tag} maxLength={5} onChange={(e) => setF({ ...f, tag: e.target.value.toUpperCase() })} required />
        </label>
        <label>
          Regionas
          <select value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>
            {['LT', 'LV', 'EE', 'PL', 'EU', 'NA', 'ASIA'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Žaidimas
        <select value={f.gameId} onChange={(e) => setF({ ...f, gameId: e.target.value })}>
          {games.data?.map((g) => (
            <option key={g._id} value={g._id}>
              {g.name} ({g.teamSize}v{g.teamSize})
            </option>
          ))}
        </select>
      </label>
      <label>
        Aprašymas
        <textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </label>
      <ErrorBox message={act.error} />
      <button type="submit" disabled={act.busy}>
        Sukurti komandą
      </button>
    </form>
  );
}

interface TeamDetails extends Ref {
  game: Game;
  captain: string;
  description: string;
  region: string;
  isRecruiting: boolean;
  stats: { matchesPlayed: number; matchesWon: number; tournamentsPlayed: number; tournamentsWon: number };
  members: { user: { _id: string; username: string; firstName: string; lastName: string; country: string }; role: string; joinedAt: string }[];
  registrations: { _id: string; status: string; placement?: number; tournament: Ref & { status: string; startsAt: string } }[];
  recentMatches: (Match & { tournament: Ref })[];
  followers: number;
  viewer: { isMember: boolean; isCaptain: boolean; isFollowing: boolean; hasPendingRequest: boolean };
}

interface Invitation {
  _id: string;
  type: 'invite' | 'request';
  user: { _id: string; username: string };
  message: string;
  createdAt: string;
}

export function TeamPage() {
  const { slug } = useParams();
  const { user, reload: reloadMe } = useAuth();
  const t = useFetch<TeamDetails>(`/teams/${slug}`);
  const act = useAction();
  const [invitee, setInvitee] = useState('');
  const invitations = useFetch<Invitation[]>(t.data?.viewer.isCaptain ? `/teams/${t.data._id}/invitations` : null);

  if (t.loading && !t.data) return <Loading />;
  if (t.error) return <ErrorBox message={t.error} />;
  const d = t.data!;
  const refresh = async () => {
    await t.reload();
    await invitations.reload();
    await reloadMe();
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="row between">
          <div>
            <span className="game-chip">{d.game.name}</span>
            <h1>
              {d.name} <span className="muted">[{d.tag}]</span>
            </h1>
            <p className="muted">
              {d.region} · {d.members.length} nariai · {d.followers} seka {d.isRecruiting && '· ieško narių'}
            </p>
            <p>{d.description}</p>
          </div>
          <div className="stat-grid small-grid">
            <div className="stat"><b>{d.stats.matchesWon}/{d.stats.matchesPlayed}</b><span>laimėti mačai</span></div>
            <div className="stat"><b>{d.stats.tournamentsWon}/{d.stats.tournamentsPlayed}</b><span>laimėti turnyrai</span></div>
          </div>
        </div>
        {user && (
          <div className="row">
            <button
              className={d.viewer.isFollowing ? 'secondary' : ''}
              onClick={() =>
                act.run(async () => {
                  if (d.viewer.isFollowing) await api.del(`/me/follows/team/${d._id}`);
                  else await api.post('/me/follows', { targetType: 'team', targetId: d._id });
                  await t.reload();
                })
              }
            >
              {d.viewer.isFollowing ? '✓ Sekate' : '+ Sekti'}
            </button>
            {!d.viewer.isMember && d.isRecruiting && !d.viewer.hasPendingRequest && (
              <button onClick={() => act.run(async () => { await api.post(`/teams/${d._id}/join-requests`, {}); await t.reload(); })}>
                Prašyti prisijungti
              </button>
            )}
            {d.viewer.hasPendingRequest && <span className="muted">Jūsų prašymas laukia kapitono patvirtinimo</span>}
            {d.viewer.isMember && !d.viewer.isCaptain && (
              <button className="link danger" onClick={() => act.run(async () => { await api.del(`/teams/${d._id}/members/${user._id}`); await refresh(); })}>
                Palikti komandą
              </button>
            )}
          </div>
        )}
        <ErrorBox message={act.error} />
      </section>

      <div className="two-col">
        <Card title="Nariai">
          <table className="table">
            <tbody>
              {d.members.map((m) => (
                <tr key={m.user._id}>
                  <td>
                    <Link to={`/u/${m.user.username}`}>{m.user.username}</Link>{' '}
                    <span className="muted small">{m.user.firstName} {m.user.lastName}</span>
                  </td>
                  <td>{ROLE_LT[m.role]}</td>
                  {d.viewer.isCaptain && (
                    <td className="actions">
                      {m.role !== 'captain' && (
                        <>
                          <select
                            value={m.role}
                            onChange={(e) => act.run(async () => { await api.patch(`/teams/${d._id}/members/${m.user._id}`, { role: e.target.value }); await t.reload(); })}
                          >
                            <option value="player">Žaidėjas</option>
                            <option value="substitute">Atsarginis</option>
                            <option value="coach">Treneris</option>
                          </select>
                          <button className="link small" onClick={() => confirm(`Perduoti kapitono teises ${m.user.username}?`) && act.run(async () => { await api.post(`/teams/${d._id}/captain`, { userId: m.user._id }); await refresh(); })}>
                            daryti kapitonu
                          </button>
                          <button className="link danger small" onClick={() => act.run(async () => { await api.del(`/teams/${d._id}/members/${m.user._id}`); await t.reload(); })}>
                            šalinti
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {d.viewer.isCaptain && (
            <div className="row">
              <input placeholder="Pakviesti (slapyvardis)" value={invitee} onChange={(e) => setInvitee(e.target.value)} />
              <button onClick={() => act.run(async () => { await api.post(`/teams/${d._id}/invitations`, { username: invitee }); setInvitee(''); await invitations.reload(); })}>
                Kviesti
              </button>
            </div>
          )}
        </Card>

        {d.viewer.isCaptain && (
          <Card title="Laukiantys kvietimai ir prašymai">
            {invitations.data?.length === 0 && <p className="muted">Nėra.</p>}
            {invitations.data?.map((i) => (
              <div key={i._id} className="row between">
                <span>
                  {i.type === 'request' ? '🙋 prašo prisijungti:' : '✉ pakviestas:'} <b>{i.user.username}</b> <span className="muted small">{i.message}</span>
                </span>
                {i.type === 'request' ? (
                  <span>
                    <button className="small" onClick={() => act.run(async () => { await api.post(`/invitations/${i._id}/accept`); await refresh(); })}>Priimti</button>{' '}
                    <button className="small secondary" onClick={() => act.run(async () => { await api.post(`/invitations/${i._id}/decline`); await refresh(); })}>Atmesti</button>
                  </span>
                ) : (
                  <button className="link small" onClick={() => act.run(async () => { await api.post(`/invitations/${i._id}/cancel`); await invitations.reload(); })}>atšaukti</button>
                )}
              </div>
            ))}
          </Card>
        )}

        <Card title="Turnyrai">
          {d.registrations.length === 0 && <p className="muted">Dar nedalyvavo.</p>}
          {d.registrations.map((r) => (
            <div key={r._id} className="row between">
              <Link to={`/tournaments/${r.tournament.slug}`}>{r.tournament.name}</Link>
              <span>
                <Badge status={r.tournament.status} /> {r.placement ? `${r.placement} vieta` : ''}
              </span>
            </div>
          ))}
        </Card>

        <Card title="Paskutiniai mačai">
          {d.recentMatches.length === 0 && <p className="muted">Mačų dar nėra.</p>}
          {d.recentMatches.map((m) => (
            <Link key={m._id} to={`/matches/${m._id}`} className="row between match-line">
              <span>
                {m.teamA?.name} <b>{m.scoreA}:{m.scoreB}</b> {m.teamB?.name}
              </span>
              <span className="muted small">
                {m.tournament.name} · {fmtDay(m.scheduledAt)} {m.winner?._id === d._id ? '✅' : '❌'}
              </span>
            </Link>
          ))}
        </Card>
      </div>
    </div>
  );
}
