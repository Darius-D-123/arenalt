import { clickhouse } from '../db/clickhouse';
import { User } from '../models';
import { logger } from '../lib/logger';

/**
 * Analitiniai įvykiai ClickHouse duomenų bazėje.
 * Įvykiai kaupiami atmintyje ir įrašomi paketais (kas 2 s arba po 500 įvykių) – ClickHouse
 * efektyviausiai priima didelius paketus, o ne pavienius INSERT.
 */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
    event_time   DateTime64(3, 'UTC'),
    event_date   Date DEFAULT toDate(event_time),
    event_type   LowCardinality(String),
    user_id      String,
    age_group    LowCardinality(String),
    entity_type  LowCardinality(String),
    entity_id    String,
    tournament_id String,
    game_id      String,
    duration_sec UInt32,
    query        String,
    properties   String
  )
  ENGINE = MergeTree
  PARTITION BY toYYYYMM(event_time)
  ORDER BY (event_type, event_time)
  TTL toDateTime(event_time) + INTERVAL 2 YEAR`,

  // Dienos suvestinė pagal įvykio tipą ir žaidimą – greitiems laiko eilučių raportams
  `CREATE TABLE IF NOT EXISTS events_daily (
    event_date Date,
    event_type LowCardinality(String),
    game_id    String,
    cnt        UInt64
  )
  ENGINE = SummingMergeTree(cnt)
  ORDER BY (event_date, event_type, game_id)`,

  `CREATE MATERIALIZED VIEW IF NOT EXISTS events_daily_mv TO events_daily AS
   SELECT toDate(event_time) AS event_date, event_type, game_id, count() AS cnt
   FROM events
   GROUP BY event_date, event_type, game_id`,

  // Vartotojo aktyvumas per dieną: praleistos sekundės ir veiksmų skaičius
  `CREATE TABLE IF NOT EXISTS user_activity_daily (
    event_date Date,
    user_id    String,
    age_group  LowCardinality(String),
    seconds    UInt64,
    actions    UInt64
  )
  ENGINE = SummingMergeTree
  ORDER BY (event_date, user_id, age_group)`,

  `CREATE MATERIALIZED VIEW IF NOT EXISTS user_activity_daily_mv TO user_activity_daily AS
   SELECT toDate(event_time) AS event_date, user_id, age_group,
          sum(duration_sec) AS seconds,
          countIf(event_type != 'session_heartbeat') AS actions
   FROM events
   WHERE user_id != ''
   GROUP BY event_date, user_id, age_group`,
];

export async function ensureClickHouseSchema() {
  for (const query of SCHEMA) await clickhouse.command({ query });
  logger.info('ClickHouse schema paruošta (events + 2 materializuoti vaizdai)');
}

export interface AnalyticsEvent {
  event_time: Date;
  event_type: string;
  user_id?: string;
  age_group?: string;
  entity_type?: string;
  entity_id?: string;
  tournament_id?: string;
  game_id?: string;
  duration_sec?: number;
  query?: string;
  properties?: Record<string, unknown>;
}

export function ageGroup(birthYear?: number | null, at = new Date()): string {
  if (!birthYear) return 'nežinoma';
  const age = at.getFullYear() - birthYear;
  if (age < 18) return '13–17';
  if (age < 25) return '18–24';
  if (age < 35) return '25–34';
  if (age < 45) return '35–44';
  return '45+';
}

// Vartotojo amžiaus grupės cache atmintyje (kad kiekvienam įvykiui nereikėtų kreiptis į MongoDB)
const userCache = new Map<string, { ageGroup: string; expires: number }>();

async function ageGroupOf(userId?: string) {
  if (!userId) return '';
  const hit = userCache.get(userId);
  if (hit && hit.expires > Date.now()) return hit.ageGroup;
  const user = await User.findById(userId).select('birthYear').lean();
  const group = ageGroup(user?.birthYear);
  userCache.set(userId, { ageGroup: group, expires: Date.now() + 10 * 60_000 });
  return group;
}

const toRow = (e: AnalyticsEvent) => ({
  event_time: e.event_time.toISOString(),
  event_type: e.event_type,
  user_id: e.user_id ?? '',
  age_group: e.age_group ?? '',
  entity_type: e.entity_type ?? '',
  entity_id: e.entity_id ?? '',
  tournament_id: e.tournament_id ?? '',
  game_id: e.game_id ?? '',
  duration_sec: e.duration_sec ?? 0,
  query: e.query ?? '',
  properties: JSON.stringify(e.properties ?? {}),
});

let buffer: ReturnType<typeof toRow>[] = [];
let timer: NodeJS.Timeout | null = null;
const MAX_BUFFER = 500;

export async function track(e: AnalyticsEvent) {
  if (e.user_id && !e.age_group) e.age_group = await ageGroupOf(e.user_id);
  buffer.push(toRow(e));
  if (buffer.length >= MAX_BUFFER) await flush();
}

export async function flush() {
  if (!buffer.length) return;
  const rows = buffer;
  buffer = [];
  try {
    await insertRows(rows);
  } catch (err) {
    logger.error(`Nepavyko įrašyti ${rows.length} įvykių į ClickHouse`, (err as Error).message);
    // Grąžiname į buferį, kad būtų bandoma dar kartą (bet neleidžiame jam augti be galo)
    buffer = [...rows, ...buffer].slice(-20_000);
  }
}

export async function insertRows(rows: ReturnType<typeof toRow>[]) {
  await clickhouse.insert({
    table: 'events',
    values: rows,
    format: 'JSONEachRow',
    clickhouse_settings: { date_time_input_format: 'best_effort' },
  });
}

/** Tiesioginis didelio kiekio įrašymas (seed skriptui) */
export async function insertBulk(events: AnalyticsEvent[]) {
  const chunk = 10_000;
  for (let i = 0; i < events.length; i += chunk) {
    await insertRows(events.slice(i, i + chunk).map(toRow));
  }
}

export function startAnalyticsFlusher() {
  timer = setInterval(() => void flush(), 2000);
}

export async function stopAnalyticsFlusher() {
  if (timer) clearInterval(timer);
  await flush();
}
