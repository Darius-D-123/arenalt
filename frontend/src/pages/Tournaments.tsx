import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs, type Game, type Paged, type Tournament } from '../api';
import { useAuth } from '../auth';
import { ErrorBox, Pager, useAction, useFetch } from '../components/ui';
import { TournamentCard } from './Home';

export default function Tournaments() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const game = params.get('game') ?? '';
  const status = params.get('status') ?? '';
  const mine = params.get('mine') === 'true';
  const page = Number(params.get('page') ?? 1);
  const games = useFetch<Game[]>('/games');
  const list = useFetch<Paged<Tournament>>(
    `/tournaments${qs({ game, status, mine: mine || undefined, page, limit: 12, sort: status === 'completed' ? '-startsAt' : 'startsAt' })}`,
  );
  const update = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('page');
    setParams(next);
  };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Turnyrai</h1>
        {user && (
          <Link to="/tournaments/new" className="btn">
            + Naujas turnyras
          </Link>
        )}
      </div>
      <div className="filters">
        <select value={game} onChange={(e) => update('game', e.target.value)}>
          <option value="">Visi žaidimai</option>
          {games.data?.map((g) => (
            <option key={g._id} value={g.slug}>
              {g.name}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => update('status', e.target.value)}>
          <option value="">Visos būsenos</option>
          <option value="registration_open">Registracija</option>
          <option value="in_progress">Vyksta</option>
          <option value="completed">Baigti</option>
          <option value="registration_closed">Registracija uždaryta</option>
        </select>
        {user && (
          <label className="check">
            <input type="checkbox" checked={mine} onChange={(e) => update('mine', e.target.checked ? 'true' : '')} /> Mano organizuojami
          </label>
        )}
        <span className="muted small">{list.data?.total ?? 0} turnyrai</span>
      </div>
      <ErrorBox message={list.error} />
      <div className="grid">{list.data?.items.map((t) => <TournamentCard key={t._id} t={t} />)}</div>
      {list.data && (
        <Pager page={page} pages={list.data.pages} onPage={(p) => setParams(new URLSearchParams({ ...Object.fromEntries(params), page: String(p) }))} />
      )}
    </div>
  );
}

export function TournamentNew() {
  const navigate = useNavigate();
  const games = useFetch<Game[]>('/games');
  const act = useAction();
  const tomorrow = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16);
  const [f, setF] = useState({
    name: '',
    gameId: '',
    description: '',
    rules: '',
    maxTeams: 8,
    bestOf: 1,
    finalBestOf: 3,
    startsAt: tomorrow,
    visibility: 'public',
    requiresApproval: false,
    commentPolicy: 'everyone',
    region: 'LT',
    locationType: 'online',
    city: '',
    prize1: 300,
    prize2: 150,
    prize3: 50,
    tags: '',
    openRegistration: true,
  });
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let created: Tournament | undefined;
    const ok = await act.run(async () => {
      created = await api.post<Tournament>('/tournaments', {
        name: f.name,
        gameId: f.gameId || games.data?.[0]?._id,
        description: f.description,
        rules: f.rules,
        maxTeams: Number(f.maxTeams),
        bestOf: Number(f.bestOf),
        finalBestOf: Number(f.finalBestOf),
        startsAt: new Date(f.startsAt).toISOString(),
        visibility: f.visibility,
        requiresApproval: f.requiresApproval,
        commentPolicy: f.commentPolicy,
        region: f.region,
        location: { type: f.locationType, city: f.city },
        prizes: [
          { place: 1, amount: Number(f.prize1) },
          { place: 2, amount: Number(f.prize2) },
          { place: 3, amount: Number(f.prize3) },
        ].filter((p) => p.amount > 0),
        tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
        openRegistration: f.openRegistration,
      });
    });
    if (ok && created) navigate(`/tournaments/${created.slug}`);
  };

  return (
    <form className="card form wide" onSubmit={submit}>
      <h2>Naujas turnyras</h2>
      <label>
        Pavadinimas
        <input value={f.name} onChange={(e) => set('name', e.target.value)} required />
      </label>
      <div className="row">
        <label>
          Žaidimas
          <select value={f.gameId} onChange={(e) => set('gameId', e.target.value)}>
            {games.data?.map((g) => (
              <option key={g._id} value={g._id}>
                {g.name} ({g.teamSize}v{g.teamSize})
              </option>
            ))}
          </select>
        </label>
        <label>
          Pradžia
          <input type="datetime-local" value={f.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
        </label>
        <label>
          Maks. komandų
          <input type="number" min={2} max={64} value={f.maxTeams} onChange={(e) => set('maxTeams', e.target.value)} />
        </label>
      </div>
      <div className="row">
        <label>
          Mačų formatas
          <select value={f.bestOf} onChange={(e) => set('bestOf', e.target.value)}>
            <option value={1}>Best of 1</option>
            <option value={3}>Best of 3</option>
            <option value={5}>Best of 5</option>
          </select>
        </label>
        <label>
          Finalas
          <select value={f.finalBestOf} onChange={(e) => set('finalBestOf', e.target.value)}>
            <option value={1}>Best of 1</option>
            <option value={3}>Best of 3</option>
            <option value={5}>Best of 5</option>
          </select>
        </label>
        <label>
          Regionas
          <select value={f.region} onChange={(e) => set('region', e.target.value)}>
            {['LT', 'LV', 'EE', 'PL', 'EU', 'NA', 'ASIA'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label>
          Matomumas
          <select value={f.visibility} onChange={(e) => set('visibility', e.target.value)}>
            <option value="public">Viešas (randamas paieškoje)</option>
            <option value="private">Privatus (su kvietimo kodu)</option>
          </select>
        </label>
        <label>
          Kas gali komentuoti
          <select value={f.commentPolicy} onChange={(e) => set('commentPolicy', e.target.value)}>
            <option value="everyone">Visi</option>
            <option value="participants">Tik dalyviai</option>
            <option value="nobody">Niekas</option>
          </select>
        </label>
        <label>
          Vieta
          <select value={f.locationType} onChange={(e) => set('locationType', e.target.value)}>
            <option value="online">Internetu</option>
            <option value="lan">LAN</option>
          </select>
        </label>
        {f.locationType === 'lan' && (
          <label>
            Miestas
            <input value={f.city} onChange={(e) => set('city', e.target.value)} />
          </label>
        )}
      </div>
      <div className="row">
        <label>
          1 vietos prizas €
          <input type="number" value={f.prize1} onChange={(e) => set('prize1', e.target.value)} />
        </label>
        <label>
          2 vieta €
          <input type="number" value={f.prize2} onChange={(e) => set('prize2', e.target.value)} />
        </label>
        <label>
          3 vieta €
          <input type="number" value={f.prize3} onChange={(e) => set('prize3', e.target.value)} />
        </label>
      </div>
      <label>
        Aprašymas
        <textarea rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} />
      </label>
      <label>
        Taisyklės
        <textarea rows={3} value={f.rules} onChange={(e) => set('rules', e.target.value)} />
      </label>
      <label>
        Žymos (kableliais)
        <input value={f.tags} onChange={(e) => set('tags', e.target.value)} placeholder="lan, kaunas, studentai" />
      </label>
      <label className="check">
        <input type="checkbox" checked={f.requiresApproval} onChange={(e) => set('requiresApproval', e.target.checked)} /> Registracijas tvirtina moderatorius
      </label>
      <label className="check">
        <input type="checkbox" checked={f.openRegistration} onChange={(e) => set('openRegistration', e.target.checked)} /> Iškart atidaryti registraciją
      </label>
      <ErrorBox message={act.error} />
      <button type="submit" disabled={act.busy}>
        Sukurti turnyrą
      </button>
    </form>
  );
}
