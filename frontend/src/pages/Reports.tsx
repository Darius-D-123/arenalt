import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, ErrorBox, useFetch } from '../components/ui';

type Row = Record<string, number | string>;
const GRID = '#2a2f45';
const C = { violet: '#7c5cff', cyan: '#22d3ee', amber: '#f59e0b', pink: '#f472b6' };

const PERIOD_LT = { day: 'Dienos', week: 'Savaitės', month: 'Mėnesiai' };
type Period = keyof typeof PERIOD_LT;

function PeriodTabs({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="tabs inline">
      {(Object.keys(PERIOD_LT) as Period[]).map((p) => (
        <button key={p} className={value === p ? 'active' : ''} onClick={() => onChange(p)}>
          {PERIOD_LT[p]}
        </button>
      ))}
    </div>
  );
}

const shortDate = (s: string) => s.slice(5);

function NewUsers() {
  const [period, setPeriod] = useState<Period>('day');
  const r = useFetch<{ total: number; series: Row[] }>(`/reports/users/registrations?period=${period}`);
  return (
    <Card title={`Nauji vartotojai (${r.data?.total ?? '…'})`} actions={<PeriodTabs value={period} onChange={setPeriod} />}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={r.data?.series ?? []}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
          <XAxis dataKey="bucket" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Bar dataKey="users" name="Registracijos" fill={C.violet} />
        </BarChart>
      </ResponsiveContainer>
    </Card>
  );
}

function TournamentActivity() {
  const [period, setPeriod] = useState<Period>('week');
  const r = useFetch<{ series: Row[] }>(`/reports/tournaments/activity?period=${period}`);
  return (
    <Card title="Turnyrų aktyvumas" actions={<PeriodTabs value={period} onChange={setPeriod} />}>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={r.data?.series ?? []}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
          <XAxis dataKey="bucket" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Legend />
          <Line dataKey="created" name="Sukurti turnyrai" stroke={C.violet} strokeWidth={2} dot={false} />
          <Line dataKey="registrations" name="Registracijos" stroke={C.cyan} strokeWidth={2} dot={false} />
          <Line dataKey="matches" name="Sužaisti mačai" stroke={C.amber} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </Card>
  );
}

const DOW = ['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št', 'Sk'];

function Heatmap() {
  const r = useFetch<{ cells: { dow: number; hour: number; views: number }[] }>('/reports/matches/views-heatmap');
  const cells = r.data?.cells ?? [];
  const max = Math.max(1, ...cells.map((c) => c.views));
  const value = (dow: number, hour: number) => cells.find((c) => c.dow === dow && c.hour === hour)?.views ?? 0;
  return (
    <Card title="Mačų peržiūros pagal dieną ir valandą">
      <div className="heatmap">
        <div />
        {Array.from({ length: 24 }, (_, h) => (
          <div key={h} className="hm-label">{h % 3 === 0 ? h : ''}</div>
        ))}
        {DOW.map((d, i) => (
          <div key={d} className="hm-row">
            <div className="hm-label">{d}</div>
            {Array.from({ length: 24 }, (_, h) => {
              const v = value(i + 1, h);
              return <div key={h} className="hm-cell" title={`${d} ${h}:00 – ${v}`} style={{ background: `rgba(124, 92, 255, ${0.08 + (v / max) * 0.92})` }} />;
            })}
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function Reports() {
  const overview = useFetch<{ dau: number; wau: number; mau: number; events30d: number; byType: { type: string; events: number }[] }>('/reports/overview');
  const top = useFetch<{ items: { tournament: { name: string; slug: string; game: string }; views: number; uniqueViewers: number; registrations: number; follows: number; comments: number; conversionPct: number }[] }>('/reports/tournaments/top?limit=10');
  const avg = useFetch<{
    teamSize: { overall: number; byGame: { game: string; teams: number; avgSize: number }[] };
    tournamentsPerTeam: { allTeams: number; participatingTeams: number };
    commentsPer: { tournament: number; match: number; overall: number };
    followersPerTournament: number;
  }>('/reports/engagement/averages');
  const byAge = useFetch<{ groups: { group: string; users: number; avgMinutesPerDay: number; avgActionsPerDay: number }[]; daily: Row[] }>('/reports/users/activity?groupBy=age');
  const bySegment = useFetch<{ groups: { group: string; users: number; avgMinutesPerDay: number; avgActionsPerDay: number }[] }>('/reports/users/activity?groupBy=segment');
  const searches = useFetch<{ items: { query: string; searches: number; users: number; avgResults: number; zeroResults: number }[] }>('/reports/search/top-queries');

  return (
    <div className="stack">
      <h1>Raportai</h1>
      <p className="muted small">Duomenys iš ClickHouse (įvykiai) ir MongoDB (agregacijos); rezultatai saugomi Redis cache 5 min.</p>
      <ErrorBox message={overview.error} />

      {overview.data && (
        <div className="stat-grid wide">
          <div className="stat"><b>{overview.data.dau}</b><span>aktyvūs per 24 val.</span></div>
          <div className="stat"><b>{overview.data.wau}</b><span>aktyvūs per 7 d.</span></div>
          <div className="stat"><b>{overview.data.mau}</b><span>aktyvūs per 30 d.</span></div>
          <div className="stat"><b>{overview.data.events30d.toLocaleString('lt-LT')}</b><span>įvykių per 30 d.</span></div>
        </div>
      )}

      <div className="two-col">
        <NewUsers />
        <TournamentActivity />
      </div>

      <Card title="Populiariausi turnyrai ir konversija (peržiūros → registracijos)">
        <table className="table">
          <thead>
            <tr><th>Turnyras</th><th>Žaidimas</th><th>Peržiūros</th><th>Unikalūs žiūrovai</th><th>Registracijos</th><th>Sekimai</th><th>Komentarai</th><th>Konversija</th></tr>
          </thead>
          <tbody>
            {top.data?.items.map((r) => (
              <tr key={r.tournament.slug}>
                <td><Link to={`/tournaments/${r.tournament.slug}`}>{r.tournament.name}</Link></td>
                <td>{r.tournament.game}</td>
                <td>{r.views}</td>
                <td>{r.uniqueViewers}</td>
                <td>{r.registrations}</td>
                <td>{r.follows}</td>
                <td>{r.comments}</td>
                <td><b>{r.conversionPct}%</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {avg.data && (
        <div className="stat-grid wide">
          <div className="stat"><b>{avg.data.teamSize.overall}</b><span>vid. komandos dydis</span></div>
          <div className="stat"><b>{avg.data.tournamentsPerTeam.participatingTeams}</b><span>vid. turnyrų dalyvavusiai komandai</span></div>
          <div className="stat"><b>{avg.data.commentsPer.tournament}</b><span>vid. komentarų po turnyru</span></div>
          <div className="stat"><b>{avg.data.commentsPer.match}</b><span>vid. komentarų po mačų</span></div>
          <div className="stat"><b>{avg.data.commentsPer.overall}</b><span>vid. komentarų bendrai</span></div>
          <div className="stat"><b>{avg.data.followersPerTournament}</b><span>vid. sekėjų turnyrui</span></div>
        </div>
      )}

      <div className="two-col">
        <Card title="Laikas platformoje pagal amžiaus grupę (min./d.)">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={byAge.data?.groups ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
              <XAxis dataKey="group" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="avgMinutesPerDay" name="Minutės per dieną" fill={C.violet} />
              <Bar dataKey="avgActionsPerDay" name="Veiksmai per dieną" fill={C.cyan} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Laikas platformoje pagal elgseną (min./d.)">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={bySegment.data?.groups ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
              <XAxis dataKey="group" />
              <YAxis />
              <Tooltip />
              <Legend />
              <Bar dataKey="avgMinutesPerDay" name="Minutės per dieną" fill={C.pink} />
              <Bar dataKey="users" name="Vartotojai" fill={C.amber} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <Card title="Vidutinis aktyvaus vartotojo laikas kiekvieną dieną">
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={byAge.data?.daily ?? []}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
            <XAxis dataKey="bucket" tickFormatter={shortDate} tick={{ fontSize: 11 }} />
            <YAxis yAxisId="l" />
            <YAxis yAxisId="r" orientation="right" />
            <Tooltip />
            <Legend />
            <Line yAxisId="l" dataKey="avg_minutes" name="Minutės" stroke={C.violet} strokeWidth={2} dot={false} />
            <Line yAxisId="r" dataKey="active_users" name="Aktyvūs vartotojai" stroke={C.cyan} strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </Card>

      <div className="two-col">
        <Card title="Populiariausios paieškos">
          <table className="table small">
            <thead><tr><th>Frazė</th><th>Paieškos</th><th>Vartotojai</th><th>Vid. rezultatų</th><th>Be rezultatų</th></tr></thead>
            <tbody>
              {searches.data?.items.map((s) => (
                <tr key={s.query}>
                  <td>{s.query}</td><td>{s.searches}</td><td>{s.users}</td><td>{s.avgResults}</td><td>{s.zeroResults}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Heatmap />
      </div>

      {overview.data && (
        <Card title={`Įvykiai pagal tipą (30 d.; heartbeat įvykių: ${(overview.data.byType.find((x) => x.type === 'session_heartbeat')?.events ?? 0).toLocaleString('lt-LT')})`}>
          <ResponsiveContainer width="100%" height={Math.max(200, overview.data.byType.length * 22)}>
            <BarChart data={overview.data.byType.filter((x) => x.type !== 'session_heartbeat')} layout="vertical" margin={{ left: 60 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} />
              <XAxis type="number" />
              <YAxis type="category" dataKey="type" tick={{ fontSize: 11 }} width={140} />
              <Tooltip />
              <Bar dataKey="events" name="Įvykiai" fill={C.cyan} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      )}
    </div>
  );
}
