import { Link } from 'react-router-dom';
import type { Game, Paged, Tournament } from '../api';
import { useAuth } from '../auth';
import { Badge, fmtDate, money, useFetch } from '../components/ui';

interface Overview {
  users: number;
  teams: number;
  tournaments: number;
  liveTournaments: number;
  openRegistrations: number;
  matchesPlayed: number;
  comments: number;
}

export function TournamentCard({ t }: { t: Tournament }) {
  return (
    <Link to={`/tournaments/${t.slug}`} className="tcard">
      <div className="tcard-top">
        <span className="game-chip">{t.game?.name}</span>
        <Badge status={t.status} />
      </div>
      <h4>{t.name}</h4>
      <div className="muted small">
        {fmtDate(t.startsAt)} · {t.counters.registeredTeams}/{t.maxTeams} komandų
      </div>
      <div className="tcard-bottom">
        <span>🏆 {money(t.prizePoolTotal)}</span>
        {t.winner && <span>Nugalėtojai: {t.winner.name}</span>}
      </div>
    </Link>
  );
}

export default function Home() {
  const { user } = useAuth();
  const stats = useFetch<Overview>('/stats/overview');
  const live = useFetch<Paged<Tournament>>('/tournaments?status=in_progress&limit=6&sort=startsAt');
  const open = useFetch<Paged<Tournament>>('/tournaments?status=registration_open&limit=6&sort=startsAt');
  const recent = useFetch<Paged<Tournament>>('/tournaments?status=completed&limit=3&sort=-startsAt');
  const games = useFetch<Game[]>('/games');

  return (
    <div className="stack">
      <section className="hero">
        <div>
          <h1>E-sporto turnyrai vienoje vietoje</h1>
          <p>Kurkite komandas, registruokitės į turnyrus, sekite tinklelius ir varžykitės lyderių lentelėse.</p>
          <div className="row">
            <Link to="/tournaments" className="btn">
              Peržiūrėti turnyrus
            </Link>
            {user ? (
              <Link to="/tournaments/new" className="btn secondary">
                Kurti turnyrą
              </Link>
            ) : (
              <Link to="/register" className="btn secondary">
                Prisijungti prie platformos
              </Link>
            )}
          </div>
        </div>
        {stats.data && (
          <div className="stat-grid">
            <div className="stat"><b>{stats.data.users}</b><span>žaidėjų</span></div>
            <div className="stat"><b>{stats.data.teams}</b><span>komandų</span></div>
            <div className="stat"><b>{stats.data.tournaments}</b><span>turnyrų</span></div>
            <div className="stat"><b>{stats.data.matchesPlayed}</b><span>sužaistų mačų</span></div>
          </div>
        )}
      </section>

      <h2>🔴 Vyksta dabar</h2>
      <div className="grid">
        {live.data?.items.map((t) => <TournamentCard key={t._id} t={t} />)}
        {live.data?.items.length === 0 && <p className="muted">Šiuo metu turnyrų nevyksta.</p>}
      </div>

      <h2>📝 Registracija atidaryta</h2>
      <div className="grid">
        {open.data?.items.map((t) => <TournamentCard key={t._id} t={t} />)}
        {open.data?.items.length === 0 && <p className="muted">Atidarytų registracijų nėra.</p>}
      </div>

      <h2>🏁 Neseniai baigti</h2>
      <div className="grid">{recent.data?.items.map((t) => <TournamentCard key={t._id} t={t} />)}</div>

      <h2>🎮 Žaidimai</h2>
      <div className="row wrap">
        {games.data?.map((g) => (
          <Link key={g._id} to={`/tournaments?game=${g.slug}`} className="game-chip big">
            {g.name} <span className="muted small">{g.teamSize}v{g.teamSize}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
