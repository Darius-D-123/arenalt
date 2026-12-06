-- ArenaLT analitikos schema (ClickHouse).
-- Backend šias lenteles sukuria automatiškai paleidžiant serverį (services/analytics.service.ts).

CREATE TABLE IF NOT EXISTS events (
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
  TTL toDateTime(event_time) + INTERVAL 2 YEAR;

CREATE TABLE IF NOT EXISTS events_daily (
    event_date Date,
    event_type LowCardinality(String),
    game_id    String,
    cnt        UInt64
  )
  ENGINE = SummingMergeTree(cnt)
  ORDER BY (event_date, event_type, game_id);

CREATE MATERIALIZED VIEW IF NOT EXISTS events_daily_mv TO events_daily AS
   SELECT toDate(event_time) AS event_date, event_type, game_id, count() AS cnt
   FROM events
   GROUP BY event_date, event_type, game_id;

CREATE TABLE IF NOT EXISTS user_activity_daily (
    event_date Date,
    user_id    String,
    age_group  LowCardinality(String),
    seconds    UInt64,
    actions    UInt64
  )
  ENGINE = SummingMergeTree
  ORDER BY (event_date, user_id, age_group);

CREATE MATERIALIZED VIEW IF NOT EXISTS user_activity_daily_mv TO user_activity_daily AS
   SELECT toDate(event_time) AS event_date, user_id, age_group,
          sum(duration_sec) AS seconds,
          countIf(event_type != 'session_heartbeat') AS actions
   FROM events
   WHERE user_id != ''
   GROUP BY event_date, user_id, age_group;
