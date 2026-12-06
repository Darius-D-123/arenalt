import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type Match } from '../api';
import Comments from '../components/Comments';
import { Badge, Card, ErrorBox, fmtDate, Loading, useAction, useFetch } from '../components/ui';

type MatchDetails = Match & {
  tournament: { _id: string; name: string; slug: string; status: string };
  reports: { team: string; scoreA: number; scoreB: number; reportedBy: { username: string }; reportedAt: string }[];
  viewer: { isStaff: boolean; canReport: boolean; side: 'A' | 'B' | null };
  counters: { views: number; comments: number };
};

function ScoreForm({ label, bestOf, onSubmit }: { label: string; bestOf: number; onSubmit: (a: number, b: number) => Promise<unknown> }) {
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  const max = Math.ceil(bestOf / 2);
  return (
    <div className="row">
      <input type="number" min={0} max={max} value={a} onChange={(e) => setA(Number(e.target.value))} className="score-input" />
      <span>:</span>
      <input type="number" min={0} max={max} value={b} onChange={(e) => setB(Number(e.target.value))} className="score-input" />
      <button onClick={() => onSubmit(a, b)}>{label}</button>
    </div>
  );
}

export default function MatchPage() {
  const { id } = useParams();
  const m = useFetch<MatchDetails>(`/matches/${id}`);
  const act = useAction();
  if (m.loading && !m.data) return <Loading />;
  if (m.error) return <ErrorBox message={m.error} />;
  const d = m.data!;
  const done = d.status === 'completed';
  const teamName = (teamId: string) => (teamId === d.teamA?._id ? d.teamA?.name : d.teamB?.name);

  return (
    <div className="stack">
      <p>
        <Link to={`/tournaments/${d.tournament.slug}`}>← {d.tournament.name}</Link>
      </p>
      <section className="card match-hero">
        <div className="muted">
          {d.label} · Best of {d.bestOf} · {fmtDate(d.scheduledAt)} · <Badge status={d.status} />
        </div>
        <div className="versus">
          <div className={`vs-team ${done && d.winner?._id === d.teamA?._id ? 'won' : ''}`}>
            {d.teamA ? <Link to={`/teams/${d.teamA.slug}`}>{d.teamA.name}</Link> : 'TBD'}
          </div>
          <div className="vs-score">{done ? `${d.scoreA} : ${d.scoreB}` : 'vs'}</div>
          <div className={`vs-team ${done && d.winner?._id === d.teamB?._id ? 'won' : ''}`}>
            {d.isBye ? 'laisvas ratas' : d.teamB ? <Link to={`/teams/${d.teamB.slug}`}>{d.teamB.name}</Link> : 'TBD'}
          </div>
        </div>
        <div className="muted small">{d.counters.views} peržiūrų</div>
      </section>

      {d.reports.length > 0 && (
        <Card title="Kapitonų pranešimai">
          {d.reports.map((r) => (
            <p key={r.team}>
              <b>{teamName(r.team)}</b> ({r.reportedBy.username}): {r.scoreA} : {r.scoreB} <span className="muted small">{fmtDate(r.reportedAt)}</span>
            </p>
          ))}
          {d.status === 'disputed' && <p className="error">Rezultatai nesutampa – sprendžia moderatorius.</p>}
        </Card>
      )}

      {d.viewer.canReport && (
        <Card title={`Pranešti rezultatą (jūs – ${d.viewer.side === 'A' ? d.teamA?.name : d.teamB?.name})`}>
          <p className="muted small">
            Rezultatas rašomas „{d.teamA?.name} : {d.teamB?.name}“. Kai abu kapitonai praneša tą patį – mačas patvirtinamas.
          </p>
          <ScoreForm label="Pranešti" bestOf={d.bestOf} onSubmit={(a, b) => act.run(async () => { await api.post(`/matches/${d._id}/report`, { scoreA: a, scoreB: b }); await m.reload(); })} />
        </Card>
      )}
      {d.viewer.isStaff && ['ready', 'disputed'].includes(d.status) && (
        <Card title="Moderatoriaus sprendimas">
          <ScoreForm label="Nustatyti galutinį rezultatą" bestOf={d.bestOf} onSubmit={(a, b) => act.run(async () => { await api.post(`/matches/${d._id}/resolve`, { scoreA: a, scoreB: b }); await m.reload(); })} />
        </Card>
      )}
      <ErrorBox message={act.error} />

      <Card title="Komentarai">
        <Comments targetType="match" targetId={d._id} canModerate={d.viewer.isStaff} />
      </Card>
    </div>
  );
}
