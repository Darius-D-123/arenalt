import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, qs, type Match, type Tournament } from '../api';
import { useAuth } from '../auth';
import Bracket from '../components/Bracket';
import Comments from '../components/Comments';
import { Badge, Card, ErrorBox, fmtDate, fmtDay, Loading, money, POLICY_LT, useAction, useFetch } from '../components/ui';

interface Viewer {
  isOrganizer: boolean;
  isModerator: boolean;
  isStaff: boolean;
  isParticipant: boolean;
  canComment: boolean;
  isFollowing: boolean;
  myTeams: { _id: string; name: string; tag: string; slug: string; registration: { _id: string; status: string } | null }[];
}
type Details = Tournament & { viewer: Viewer };
interface Registration {
  _id: string;
  team: { _id: string; name: string; tag: string; slug: string; region: string };
  roster: { user: string; username: string; role: string }[];
  status: string;
  seed?: number;
  placement?: number;
  createdAt: string;
}
interface Announcement {
  _id: string;
  title: string;
  body: string;
  pinned: boolean;
  author: { username: string };
  createdAt: string;
}

const TABS = ['Apžvalga', 'Komandos', 'Tinklelis', 'Komentarai'] as const;

export default function TournamentPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const code = params.get('code') ?? undefined;
  const { user } = useAuth();
  const details = useFetch<Details>(`/tournaments/${slug}${qs({ code })}`);
  const [tab, setTab] = useState<string>('Apžvalga');
  const t = details.data;

  if (details.loading && !t) return <Loading />;
  if (details.error) return <ErrorBox message={details.error} />;
  if (!t) return null;

  const tabs = t.viewer.isStaff ? [...TABS, 'Valdymas'] : [...TABS];

  return (
    <div className="stack">
      <section className="t-header card">
        <div className="row between">
          <div>
            <div className="row">
              <span className="game-chip">{t.game.name}</span>
              <Badge status={t.status} />
              {t.visibility === 'private' && <span className="badge">Privatus</span>}
            </div>
            <h1>{t.name}</h1>
            <p className="muted">
              {fmtDate(t.startsAt)} · {t.location?.type === 'lan' ? `LAN, ${t.location.city}` : 'Internetu'} · {t.region} · organizatorius{' '}
              <Link to={`/u/${t.organizer.username}`}>{t.organizer.username}</Link>
            </p>
          </div>
          <div className="t-side">
            <div className="big-number">{money(t.prizePoolTotal)}</div>
            <div className="muted small">prizinis fondas</div>
            <div className="small">
              {t.counters.registeredTeams}/{t.maxTeams} komandų · {t.counters.followers} seka · {t.counters.views} peržiūrų
            </div>
            {user && <FollowButton t={t} onChange={details.reload} />}
          </div>
        </div>
        {t.winner && (
          <div className="winner-banner">
            🏆 Nugalėtojai: <Link to={`/teams/${t.winner.slug}`}>{t.winner.name}</Link>
          </div>
        )}
        {user && t.status === 'registration_open' && <RegisterPanel t={t} code={code} onChange={details.reload} />}
      </section>

      <div className="tabs">
        {tabs.map((x) => (
          <button key={x} className={tab === x ? 'active' : ''} onClick={() => setTab(x)}>
            {x}
          </button>
        ))}
      </div>

      {tab === 'Apžvalga' && <Overview t={t} />}
      {tab === 'Komandos' && <Teams t={t} onChange={details.reload} />}
      {tab === 'Tinklelis' && <BracketTab t={t} />}
      {tab === 'Komentarai' && (
        <Card>
          <Comments targetType="tournament" targetId={t._id} canModerate={t.viewer.isStaff} />
        </Card>
      )}
      {tab === 'Valdymas' && <Manage t={t} onChange={details.reload} />}
    </div>
  );
}

function FollowButton({ t, onChange }: { t: Details; onChange: () => void }) {
  const act = useAction();
  const toggle = () =>
    act.run(async () => {
      if (t.viewer.isFollowing) await api.del(`/me/follows/tournament/${t._id}`);
      else await api.post('/me/follows', { targetType: 'tournament', targetId: t._id });
      onChange();
    });
  return (
    <button className={t.viewer.isFollowing ? 'secondary' : ''} onClick={toggle} disabled={act.busy}>
      {t.viewer.isFollowing ? '✓ Sekate' : '+ Sekti'}
    </button>
  );
}

function RegisterPanel({ t, code, onChange }: { t: Details; code?: string; onChange: () => void }) {
  const act = useAction();
  const [inviteCode, setInviteCode] = useState(code ?? '');
  const free = t.viewer.myTeams.filter((x) => !x.registration || x.registration.status === 'withdrawn');
  const registered = t.viewer.myTeams.filter((x) => x.registration && ['pending', 'approved'].includes(x.registration.status));
  const [teamId, setTeamId] = useState('');

  if (!t.viewer.myTeams.length) {
    return <p className="muted small">Norėdami registruotis, turite būti {t.game.name} komandos kapitonas.</p>;
  }
  return (
    <div className="register-panel">
      {registered.map((x) => (
        <div key={x._id} className="row">
          <span>
            Jūsų komanda <b>{x.name}</b>: <Badge status={x.registration!.status} />
          </span>
          <button
            className="link danger"
            onClick={() => act.run(async () => { await api.del(`/tournaments/${t._id}/registrations/${x.registration!._id}`); onChange(); })}
          >
            atšaukti registraciją
          </button>
        </div>
      ))}
      {free.length > 0 && (
        <div className="row">
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">Pasirinkite komandą…</option>
            {free.map((x) => (
              <option key={x._id} value={x._id}>
                {x.name} [{x.tag}]
              </option>
            ))}
          </select>
          {t.visibility === 'private' && !t.viewer.isStaff && (
            <input placeholder="Kvietimo kodas" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} />
          )}
          <button
            disabled={!teamId || act.busy}
            onClick={() =>
              act.run(async () => {
                await api.post(`/tournaments/${t._id}/registrations`, { teamId, inviteCode: inviteCode || undefined });
                onChange();
              })
            }
          >
            Registruoti komandą
          </button>
        </div>
      )}
      <ErrorBox message={act.error} />
    </div>
  );
}

function Overview({ t }: { t: Details }) {
  const ann = useFetch<Announcement[]>(`/tournaments/${t._id}/announcements`);
  return (
    <div className="two-col">
      <div className="stack">
        {ann.data && ann.data.length > 0 && (
          <Card title="📢 Skelbimai">
            {ann.data.map((a) => (
              <div key={a._id} className="announcement">
                <b>{a.pinned ? '📌 ' : ''}{a.title}</b>
                <span className="muted small"> · {a.author.username}, {fmtDay(a.createdAt)}</span>
                <p>{a.body}</p>
              </div>
            ))}
          </Card>
        )}
        <Card title="Aprašymas">
          <p className="pre">{t.description || '—'}</p>
        </Card>
        <Card title="Taisyklės">
          <p className="pre">{t.rules || '—'}</p>
        </Card>
      </div>
      <div className="stack">
        <Card title="Informacija">
          <dl className="info">
            <dt>Formatas</dt><dd>Vienos eliminacijos, Bo{t.bestOf} (finalas Bo{t.finalBestOf})</dd>
            <dt>Registracija</dt><dd>{t.requiresApproval ? 'Su patvirtinimu' : 'Automatinė'}</dd>
            <dt>Komentuoti gali</dt><dd>{POLICY_LT[t.commentPolicy]}</dd>
            <dt>Moderatoriai</dt><dd>{t.moderators.map((m) => m.username).join(', ') || '—'}</dd>
            <dt>Žymos</dt><dd>{t.tags.join(', ') || '—'}</dd>
          </dl>
        </Card>
        <Card title="Prizai">
          {t.prizes.map((p) => (
            <div key={p.place} className="row between">
              <span>{p.place} vieta</span>
              <b>{money(p.amount)}</b>
            </div>
          ))}
        </Card>
        {t.standings && t.standings.length > 0 && (
          <Card title="Galutinės vietos">
            {t.standings.map((s) => (
              <div key={s.team._id} className="row between">
                <span>{s.place}.</span>
                <Link to={`/teams/${s.team.slug}`}>{s.team.name}</Link>
              </div>
            ))}
          </Card>
        )}
      </div>
    </div>
  );
}

function Teams({ t, onChange }: { t: Details; onChange: () => void }) {
  const regs = useFetch<Registration[]>(`/tournaments/${t._id}/registrations`);
  const act = useAction();
  const review = (id: string, status: 'approved' | 'rejected') =>
    act.run(async () => {
      await api.patch(`/tournaments/${t._id}/registrations/${id}`, { status });
      await regs.reload();
      onChange();
    });
  const remove = (id: string) =>
    act.run(async () => {
      await api.del(`/tournaments/${t._id}/registrations/${id}`);
      await regs.reload();
      onChange();
    });
  const active = regs.data?.filter((r) => ['pending', 'approved'].includes(r.status)) ?? [];
  const canEdit = t.viewer.isStaff && ['registration_open', 'registration_closed'].includes(t.status);

  return (
    <Card title={`Komandos (${active.length})`}>
      <ErrorBox message={act.error || regs.error} />
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>Komanda</th>
            <th>Sudėtis</th>
            <th>Būsena</th>
            {t.status === 'completed' && <th>Vieta</th>}
            {canEdit && <th />}
          </tr>
        </thead>
        <tbody>
          {regs.data?.map((r) => (
            <tr key={r._id}>
              <td>{r.seed ?? ''}</td>
              <td>
                <Link to={`/teams/${r.team.slug}`}>{r.team.name}</Link> <span className="muted">[{r.team.tag}]</span>
              </td>
              <td className="small">{r.roster.map((x) => `${x.username}${x.role === 'captain' ? ' (K)' : ''}`).join(', ')}</td>
              <td>
                <Badge status={r.status} />
              </td>
              {t.status === 'completed' && <td>{r.placement ?? '—'}</td>}
              {canEdit && (
                <td className="actions">
                  {r.status === 'pending' && (
                    <>
                      <button className="small" onClick={() => review(r._id, 'approved')}>Patvirtinti</button>
                      <button className="small secondary" onClick={() => review(r._id, 'rejected')}>Atmesti</button>
                    </>
                  )}
                  {['pending', 'approved'].includes(r.status) && (
                    <button className="small link danger" onClick={() => remove(r._id)}>pašalinti</button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {regs.data?.length === 0 && <p className="muted">Dar nėra užsiregistravusių komandų.</p>}
    </Card>
  );
}

function BracketTab({ t }: { t: Details }) {
  const b = useFetch<{ rounds: { round: number; label: string; matches: Match[] }[] }>(`/tournaments/${t._id}/bracket`);
  return (
    <Card title="Tinklelis">
      {b.loading ? <Loading /> : <Bracket rounds={b.data?.rounds ?? []} />}
    </Card>
  );
}

function Manage({ t, onChange }: { t: Details; onChange: () => void }) {
  const navigate = useNavigate();
  const act = useAction();
  const [seeding, setSeeding] = useState('random');
  const [moderator, setModerator] = useState('');
  const [ann, setAnn] = useState({ title: '', body: '', pinned: false });
  const stats = useFetch<{ totals: Record<string, number>; series: Record<string, number | string>[] }>(`/tournaments/${t._id}/stats`);
  const log = useFetch<{ _id: string; action: string; details: string; actor: { username: string }; createdAt: string }[]>(
    `/tournaments/${t._id}/moderation-log`,
  );
  const done = async () => {
    onChange();
    await log.reload();
  };
  const setStatus = (status: string) => act.run(async () => { await api.post(`/tournaments/${t._id}/status`, { status }); await done(); });

  return (
    <div className="stack">
      <ErrorBox message={act.error} />
      <Card title="Turnyro eiga">
        <div className="row wrap">
          {t.status === 'draft' && <button onClick={() => setStatus('registration_open')}>Atidaryti registraciją</button>}
          {t.status === 'registration_open' && <button onClick={() => setStatus('registration_closed')}>Uždaryti registraciją</button>}
          {t.status === 'registration_closed' && <button className="secondary" onClick={() => setStatus('registration_open')}>Vėl atidaryti registraciją</button>}
          {['registration_open', 'registration_closed'].includes(t.status) && (
            <>
              <select value={seeding} onChange={(e) => setSeeding(e.target.value)}>
                <option value="random">Atsitiktinis išdėstymas</option>
                <option value="ranked">Pagal reitingą</option>
              </select>
              <button onClick={() => act.run(async () => { await api.post(`/tournaments/${t._id}/bracket`, { seeding }); await done(); })}>
                ⚔ Generuoti tinklelį ir pradėti
              </button>
            </>
          )}
          {t.viewer.isOrganizer && !['completed', 'cancelled'].includes(t.status) && (
            <button className="danger" onClick={() => confirm('Atšaukti turnyrą?') && setStatus('cancelled')}>Atšaukti turnyrą</button>
          )}
          {t.viewer.isOrganizer && !['in_progress', 'completed'].includes(t.status) && (
            <button
              className="link danger"
              onClick={() =>
                confirm('Ištrinti turnyrą visam laikui?') &&
                act.run(async () => { await api.del(`/tournaments/${t._id}`); navigate('/tournaments'); })
              }
            >
              ištrinti
            </button>
          )}
        </div>
        {t.inviteCode && (
          <p className="small">
            Kvietimo kodas: <code>{t.inviteCode}</code> · nuoroda: <code>{`${location.origin}/tournaments/${t.slug}?code=${t.inviteCode}`}</code>
          </p>
        )}
      </Card>

      <div className="two-col">
        {t.viewer.isOrganizer && (
          <Card title="Moderatoriai">
            {t.moderators.map((m) => (
              <div key={m._id} className="row between">
                <span>{m.username}</span>
                <button className="link danger small" onClick={() => act.run(async () => { await api.del(`/tournaments/${t._id}/moderators/${m._id}`); await done(); })}>
                  pašalinti
                </button>
              </div>
            ))}
            <div className="row">
              <input placeholder="slapyvardis" value={moderator} onChange={(e) => setModerator(e.target.value)} />
              <button onClick={() => act.run(async () => { await api.post(`/tournaments/${t._id}/moderators`, { username: moderator }); setModerator(''); await done(); })}>
                Paskirti
              </button>
            </div>
          </Card>
        )}
        <Card title="Naujas skelbimas">
          <input placeholder="Antraštė" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
          <textarea rows={3} placeholder="Tekstas" value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} />
          <label className="check">
            <input type="checkbox" checked={ann.pinned} onChange={(e) => setAnn({ ...ann, pinned: e.target.checked })} /> Prisegti
          </label>
          <button onClick={() => act.run(async () => { await api.post(`/tournaments/${t._id}/announcements`, ann); setAnn({ title: '', body: '', pinned: false }); await done(); })}>
            Paskelbti sekėjams
          </button>
        </Card>
      </div>

      <Card title="📈 Statistika (ClickHouse, 30 d.)">
        {stats.data && (
          <>
            <div className="row wrap">
              <span className="stat-pill">Peržiūros: <b>{stats.data.totals.views}</b></span>
              <span className="stat-pill">Mačų peržiūros: <b>{stats.data.totals.matchViews}</b></span>
              <span className="stat-pill">Komentarai: <b>{stats.data.totals.comments}</b></span>
              <span className="stat-pill">Nauji sekėjai: <b>{stats.data.totals.follows}</b></span>
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={stats.data.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2f45" />
                <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="views" name="Peržiūros" fill="#7c5cff" />
                <Bar dataKey="match_views" name="Mačų peržiūros" fill="#22d3ee" />
              </BarChart>
            </ResponsiveContainer>
          </>
        )}
      </Card>

      <Card title="Moderavimo žurnalas">
        <table className="table small">
          <tbody>
            {log.data?.map((l) => (
              <tr key={l._id}>
                <td>{fmtDate(l.createdAt)}</td>
                <td>{l.actor.username}</td>
                <td>{l.action}</td>
                <td>{l.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

