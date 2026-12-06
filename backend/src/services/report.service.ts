import { clickhouse } from '../db/clickhouse';
import { Comment, Match, Registration, Team, Tournament } from '../models';
import { cached, hashKey } from '../lib/cache';

/**
 * FR12 raportai. Laiko eilutės ir elgsenos analizė – ClickHouse, struktūriniai vidurkiai – MongoDB agregacijos.
 * Visi raportai saugomi Redis cache 5 min. (žyma „reports“).
 */
export type Period = 'day' | 'week' | 'month';

export interface Range {
  from: Date;
  to: Date;
}

const DAY = 24 * 3600 * 1000;

export function defaultRange(period: Period, from?: Date, to?: Date): Range {
  const end = to ?? new Date();
  const span = period === 'day' ? 30 : period === 'week' ? 7 * 12 : 365;
  return { from: from ?? new Date(end.getTime() - span * DAY), to: end };
}

const BUCKET: Record<Period, string> = {
  day: 'event_date',
  week: 'toMonday(event_date)',
  month: 'toStartOfMonth(event_date)',
};

const chDate = (d: Date) => d.toISOString().slice(0, 10);
const chDateTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

async function query<T>(sql: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const rs = await clickhouse.query({ query: sql, query_params: params, format: 'JSONEachRow' });
  return rs.json<T>();
}

/** Papildo laiko eilutę trūkstamais (nuliniais) intervalais */
function fillSeries(rows: { bucket: string; [k: string]: unknown }[], period: Period, range: Range, keys: string[]) {
  const byBucket = new Map(rows.map((r) => [r.bucket, r]));
  const out: Record<string, unknown>[] = [];
  const d = new Date(range.from.toISOString().slice(0, 10) + 'T00:00:00Z');
  if (period === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  if (period === 'month') d.setUTCDate(1);
  while (d <= range.to) {
    const bucket = d.toISOString().slice(0, 10);
    const row = byBucket.get(bucket);
    out.push({ bucket, ...Object.fromEntries(keys.map((k) => [k, Number(row?.[k] ?? 0)])) });
    if (period === 'day') d.setUTCDate(d.getUTCDate() + 1);
    else if (period === 'week') d.setUTCDate(d.getUTCDate() + 7);
    else d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

const report = <T>(name: string, params: unknown, fn: () => Promise<T>) =>
  cached(`report:${name}:${hashKey(params)}`, 300, ['reports'], fn);

// 1. Nauji vartotojai per laikotarpį
export function newUsers(period: Period, range: Range) {
  return report('new-users', { period, range }, async () => {
    const rows = await query<{ bucket: string; users: string }>(
      `SELECT toString(${BUCKET[period]}) AS bucket, sum(cnt) AS users
       FROM events_daily
       WHERE event_type = 'user_registered' AND event_date BETWEEN {from:Date} AND {to:Date}
       GROUP BY bucket ORDER BY bucket`,
      { from: chDate(range.from), to: chDate(range.to) },
    );
    const series = fillSeries(rows, period, range, ['users']);
    return { period, ...range, total: series.reduce((s, r) => s + Number(r.users), 0), series };
  });
}

// 2. Turnyrų aktyvumas: sukurti turnyrai, registracijos, sužaisti mačai
export function tournamentActivity(period: Period, range: Range, gameId?: string) {
  return report('tournament-activity', { period, range, gameId }, async () => {
    const rows = await query<{ bucket: string; created: string; registrations: string; matches: string }>(
      `SELECT toString(${BUCKET[period]}) AS bucket,
              sumIf(cnt, event_type = 'tournament_created') AS created,
              sumIf(cnt, event_type = 'team_registered') AS registrations,
              sumIf(cnt, event_type = 'match_completed') AS matches
       FROM events_daily
       WHERE event_date BETWEEN {from:Date} AND {to:Date}
         AND event_type IN ('tournament_created', 'team_registered', 'match_completed')
         ${gameId ? 'AND game_id = {gameId:String}' : ''}
       GROUP BY bucket ORDER BY bucket`,
      { from: chDate(range.from), to: chDate(range.to), gameId },
    );
    return { period, ...range, series: fillSeries(rows, period, range, ['created', 'registrations', 'matches']) };
  });
}

// 3. Populiariausi turnyrai ir peržiūrų → registracijų konversija
export function topTournaments(range: Range, limit: number) {
  return report('top-tournaments', { range, limit }, async () => {
    const rows = await query<{ tournament_id: string; views: string; viewers: string; registrations: string; follows: string; comments: string }>(
      `SELECT tournament_id,
              countIf(event_type = 'tournament_view') AS views,
              uniqExactIf(user_id, event_type = 'tournament_view' AND user_id != '') AS viewers,
              countIf(event_type = 'team_registered') AS registrations,
              countIf(event_type = 'follow') AS follows,
              countIf(event_type = 'comment_created') AS comments
       FROM events
       WHERE tournament_id != '' AND event_time BETWEEN {from:DateTime('UTC')} AND {to:DateTime('UTC')}
       GROUP BY tournament_id
       ORDER BY views DESC
       LIMIT {limit:UInt32}`,
      { from: chDateTime(range.from), to: chDateTime(range.to), limit },
    );
    const tournaments = await Tournament.find({ _id: { $in: rows.map((r) => r.tournament_id) } })
      .select('name slug status game')
      .populate('game', 'name')
      .lean();
    const byId = new Map(tournaments.map((t) => [String(t._id), t]));
    return {
      ...range,
      items: rows
        .filter((r) => byId.has(r.tournament_id))
        .map((r) => {
          const t = byId.get(r.tournament_id)!;
          const viewers = Number(r.viewers);
          const registrations = Number(r.registrations);
          return {
            tournament: { _id: t._id, name: t.name, slug: t.slug, status: t.status, game: (t.game as unknown as { name: string })?.name },
            views: Number(r.views),
            uniqueViewers: viewers,
            registrations,
            follows: Number(r.follows),
            comments: Number(r.comments),
            conversionPct: viewers ? Math.round((registrations / viewers) * 1000) / 10 : 0,
          };
        }),
    };
  });
}

// 4. Vidurkiai (MongoDB agregacijos): komandos dydis, turnyrai komandai, komentarai po turnyru / mačų / bendrai
export function engagementAverages() {
  return report('averages', {}, async () => {
    const [teamSizes, regsPerTeam, teamsCount, commentsByType, tournamentsCount, matchesCount, followers] = await Promise.all([
      Team.aggregate([
        { $group: { _id: '$game', teams: { $sum: 1 }, avgSize: { $avg: { $size: '$members' } } } },
        { $lookup: { from: 'games', localField: '_id', foreignField: '_id', as: 'game' } },
        { $project: { _id: 0, game: { $first: '$game.name' }, teams: 1, avgSize: { $round: ['$avgSize', 2] } } },
        { $sort: { teams: -1 } },
      ]),
      Registration.aggregate([
        { $match: { status: 'approved' } },
        { $group: { _id: '$team', tournaments: { $sum: 1 } } },
        { $group: { _id: null, avg: { $avg: '$tournaments' }, teams: { $sum: 1 }, total: { $sum: '$tournaments' } } },
      ]),
      Team.estimatedDocumentCount(),
      Comment.aggregate([{ $match: { isDeleted: false } }, { $group: { _id: '$targetType', count: { $sum: 1 } } }]),
      Tournament.countDocuments(),
      Match.countDocuments({ isBye: false }),
      Tournament.aggregate([{ $group: { _id: null, avg: { $avg: '$counters.followers' } } }]),
    ]);
    const comments = Object.fromEntries(commentsByType.map((c: { _id: string; count: number }) => [c._id, c.count]));
    const onTournaments = comments.tournament ?? 0;
    const onMatches = comments.match ?? 0;
    const round = (n: number) => Math.round(n * 100) / 100;
    const totalTeamMembers = teamSizes.reduce((s: number, g: { teams: number; avgSize: number }) => s + g.teams * g.avgSize, 0);
    return {
      teamSize: {
        overall: teamsCount ? round(totalTeamMembers / teamsCount) : 0,
        byGame: teamSizes,
      },
      tournamentsPerTeam: {
        // Vidurkis tarp visų komandų ir tik tarp dalyvavusių
        allTeams: teamsCount ? round((regsPerTeam[0]?.total ?? 0) / teamsCount) : 0,
        participatingTeams: round(regsPerTeam[0]?.avg ?? 0),
      },
      commentsPer: {
        tournament: tournamentsCount ? round(onTournaments / tournamentsCount) : 0,
        match: matchesCount ? round(onMatches / matchesCount) : 0,
        overall: tournamentsCount + matchesCount ? round((onTournaments + onMatches) / (tournamentsCount + matchesCount)) : 0,
      },
      followersPerTournament: round(followers[0]?.avg ?? 0),
    };
  });
}

// 5. Vartotojų aktyvumas: kiek minučių per dieną praleidžiama platformoje pagal amžiaus grupę ir elgsenos segmentą
export function userActivity(range: Range, groupBy: 'age' | 'segment') {
  return report('user-activity', { range, groupBy }, async () => {
    const groupExpr =
      groupBy === 'age'
        ? 'age_group'
        : `multiIf(org_actions > 0, 'organizatorius', player_actions > 0, 'žaidėjas', comments > 0, 'komentatorius', 'žiūrovas')`;
    const groups = await query<{ grp: string; users: string; avg_minutes: number; avg_actions: number }>(
      `SELECT ${groupExpr} AS grp,
              count() AS users,
              round(avg(minutes_per_day), 1) AS avg_minutes,
              round(avg(actions_per_day), 1) AS avg_actions
       FROM (
         SELECT user_id,
                any(age_group) AS age_group,
                sum(duration_sec) / 60 / uniqExact(toDate(event_time)) AS minutes_per_day,
                countIf(event_type != 'session_heartbeat') / uniqExact(toDate(event_time)) AS actions_per_day,
                countIf(event_type = 'tournament_created') AS org_actions,
                countIf(event_type IN ('team_created', 'team_joined', 'team_registered')) AS player_actions,
                countIf(event_type = 'comment_created') AS comments
         FROM events
         WHERE user_id != '' AND event_time BETWEEN {from:DateTime('UTC')} AND {to:DateTime('UTC')}
         GROUP BY user_id
       )
       GROUP BY grp
       ORDER BY grp`,
      { from: chDateTime(range.from), to: chDateTime(range.to) },
    );
    // Vidutinis aktyvaus vartotojo laikas kiekvieną dieną (iš materializuoto vaizdo)
    const daily = await query<{ bucket: string; avg_minutes: number; active_users: string }>(
      `SELECT toString(event_date) AS bucket,
              round(avg(secs) / 60, 1) AS avg_minutes,
              count() AS active_users
       FROM (
         SELECT event_date, user_id, sum(seconds) AS secs
         FROM user_activity_daily
         WHERE event_date BETWEEN {from:Date} AND {to:Date}
         GROUP BY event_date, user_id
       )
       GROUP BY event_date ORDER BY event_date`,
      { from: chDate(range.from), to: chDate(range.to) },
    );
    return {
      ...range,
      groupBy,
      groups: groups.map((g) => ({
        group: g.grp,
        users: Number(g.users),
        avgMinutesPerDay: Number(g.avg_minutes),
        avgActionsPerDay: Number(g.avg_actions),
      })),
      daily: fillSeries(daily, 'day', range, ['avg_minutes', 'active_users']),
    };
  });
}

// 6. Populiariausios paieškos frazės
export function topSearches(range: Range, limit: number) {
  return report('top-searches', { range, limit }, async () => {
    const rows = await query<{ query: string; searches: string; users: string; avg_results: number; zero_results: string }>(
      `SELECT query,
              count() AS searches,
              uniqExactIf(user_id, user_id != '') AS users,
              round(avg(JSONExtractInt(properties, 'total')), 1) AS avg_results,
              countIf(JSONExtractInt(properties, 'total') = 0) AS zero_results
       FROM events
       WHERE event_type = 'search' AND query != '' AND event_time BETWEEN {from:DateTime('UTC')} AND {to:DateTime('UTC')}
       GROUP BY query
       ORDER BY searches DESC
       LIMIT {limit:UInt32}`,
      { from: chDateTime(range.from), to: chDateTime(range.to), limit },
    );
    return {
      ...range,
      items: rows.map((r) => ({
        query: r.query,
        searches: Number(r.searches),
        users: Number(r.users),
        avgResults: Number(r.avg_results),
        zeroResults: Number(r.zero_results),
      })),
    };
  });
}

// 7. Mačų peržiūros pagal savaitės dieną ir valandą (Vilniaus laiku)
export function matchViewsHeatmap(range: Range) {
  return report('match-heatmap', { range }, async () => {
    const rows = await query<{ dow: number; hour: number; views: string }>(
      `SELECT toDayOfWeek(event_time, 0, 'Europe/Vilnius') AS dow,
              toHour(event_time, 'Europe/Vilnius') AS hour,
              count() AS views
       FROM events
       WHERE event_type = 'match_view' AND event_time BETWEEN {from:DateTime('UTC')} AND {to:DateTime('UTC')}
       GROUP BY dow, hour
       ORDER BY dow, hour`,
      { from: chDateTime(range.from), to: chDateTime(range.to) },
    );
    return { ...range, cells: rows.map((r) => ({ dow: Number(r.dow), hour: Number(r.hour), views: Number(r.views) })) };
  });
}

// 8. Suvestinė: DAU / WAU / MAU ir įvykių pasiskirstymas
export function analyticsOverview() {
  return report('overview', {}, async () => {
    const [users] = await query<{ dau: string; wau: string; mau: string; events30: string }>(
      `SELECT uniqExactIf(user_id, event_time > now() - INTERVAL 1 DAY AND user_id != '') AS dau,
              uniqExactIf(user_id, event_time > now() - INTERVAL 7 DAY AND user_id != '') AS wau,
              uniqExactIf(user_id, user_id != '') AS mau,
              count() AS events30
       FROM events
       WHERE event_time > now() - INTERVAL 30 DAY`,
    );
    const byType = await query<{ event_type: string; events: string }>(
      `SELECT event_type, sum(cnt) AS events
       FROM events_daily
       WHERE event_date > today() - 30
       GROUP BY event_type ORDER BY events DESC`,
    );
    return {
      dau: Number(users?.dau ?? 0),
      wau: Number(users?.wau ?? 0),
      mau: Number(users?.mau ?? 0),
      events30d: Number(users?.events30 ?? 0),
      byType: byType.map((r) => ({ type: r.event_type, events: Number(r.events) })),
    };
  });
}

// Turnyro statistika organizatoriui: peržiūros per dieną, unikalūs žiūrovai, komentarai, sekimai
export function tournamentStats(tournamentId: string, range: Range) {
  return cached(`report:tournament:${tournamentId}:${hashKey(range)}`, 120, ['reports', `tournament:${tournamentId}`], async () => {
    const rows = await query<{ bucket: string; views: string; viewers: string; comments: string; follows: string; match_views: string }>(
      `SELECT toString(toDate(event_time)) AS bucket,
              countIf(event_type = 'tournament_view') AS views,
              uniqExactIf(user_id, event_type = 'tournament_view' AND user_id != '') AS viewers,
              countIf(event_type = 'comment_created') AS comments,
              countIf(event_type = 'follow') AS follows,
              countIf(event_type = 'match_view') AS match_views
       FROM events
       WHERE tournament_id = {id:String} AND event_time BETWEEN {from:DateTime('UTC')} AND {to:DateTime('UTC')}
       GROUP BY bucket ORDER BY bucket`,
      { id: tournamentId, from: chDateTime(range.from), to: chDateTime(range.to) },
    );
    const series = fillSeries(rows, 'day', range, ['views', 'viewers', 'comments', 'follows', 'match_views']);
    const sum = (k: string) => series.reduce((s, r) => s + Number(r[k]), 0);
    return {
      ...range,
      totals: { views: sum('views'), comments: sum('comments'), follows: sum('follows'), matchViews: sum('match_views') },
      series,
    };
  });
}
