import { Link } from 'react-router-dom';
import type { Match } from '../api';

interface Round {
  round: number;
  label: string;
  matches: Match[];
}

function Side({ team, score, won, hide }: { team: Match['teamA']; score: number; won: boolean; hide: boolean }) {
  return (
    <div className={`side ${won ? 'won' : ''}`}>
      <span className="team-name">{team ? `${team.name}` : 'TBD'}</span>
      {!hide && <span className="score">{score}</span>}
    </div>
  );
}

/** Vienos eliminacijos tinklelis: stulpelis kiekvienam raundui */
export default function Bracket({ rounds }: { rounds: Round[] }) {
  if (!rounds.length) return <p className="muted">Tinklelis dar nesugeneruotas.</p>;
  return (
    <div className="bracket">
      {rounds.map((r) => (
        <div className="round" key={r.round}>
          <h4>{r.label}</h4>
          <div className="round-matches">
            {r.matches.map((m) => {
              const done = m.status === 'completed';
              const winA = done && m.winner?._id === m.teamA?._id;
              const winB = done && m.winner?._id === m.teamB?._id;
              return (
                <Link to={`/matches/${m._id}`} key={m._id} className={`bmatch status-${m.status}`}>
                  <Side team={m.teamA} score={m.scoreA} won={winA} hide={!done || m.isBye} />
                  {m.isBye ? (
                    <div className="side bye">laisvas ratas</div>
                  ) : (
                    <Side team={m.teamB} score={m.scoreB} won={winB} hide={!done} />
                  )}
                  {m.status === 'disputed' && <div className="tag-dispute">ginčas</div>}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
