# Analitika (ClickHouse)

## Kaip kaupiami įvykiai

1. Servisai po kiekvieno veiksmo paskelbia domeno įvykį (pvz. `tournament.viewed`, `comment.created`).
2. `subscribers/analytics.subscriber.ts` paverčia jį analitiniu įvykiu, prideda vartotojo amžiaus grupę
   ir įdeda į buferį atmintyje.
3. Buferis kas 2 s (arba sukaupus 500 įvykių) įrašomas į ClickHouse vienu `INSERT ... FORMAT JSONEachRow` paketu.
4. Naršyklė kas 60 s siunčia `POST /api/v1/events/heartbeat`, kol skirtukas aktyvus – taip skaičiuojamas laikas platformoje.

## Schema

```sql
CREATE TABLE events (
  event_time    DateTime64(3, 'UTC'),
  event_date    Date DEFAULT toDate(event_time),
  event_type    LowCardinality(String),
  user_id       String,
  age_group     LowCardinality(String),
  entity_type   LowCardinality(String),
  entity_id     String,
  tournament_id String,
  game_id       String,
  duration_sec  UInt32,
  query         String,
  properties    String          -- JSON
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(event_time)
ORDER BY (event_type, event_time)
TTL toDateTime(event_time) + INTERVAL 2 YEAR;
```

Materializuoti vaizdai (atnaujinami automatiškai kiekvieno INSERT metu):

| Lentelė | Variklis | Turinys |
|---|---|---|
| `events_daily` ← `events_daily_mv` | SummingMergeTree | įvykių skaičius per dieną pagal tipą ir žaidimą |
| `user_activity_daily` ← `user_activity_daily_mv` | SummingMergeTree | vartotojo sekundės ir veiksmai per dieną |

## Įvykių tipai

| Tipas | Kada |
|---|---|
| `user_registered`, `user_login`, `user_logout` | registracija, prisijungimas, atsijungimas |
| `session_heartbeat` | kas 60 s aktyvioje sesijoje (`duration_sec = 60`) |
| `page_view`, `profile_view`, `team_view`, `tournament_view`, `match_view` | peržiūros |
| `team_created`, `team_joined`, `team_registered` | komandos veiksmai, registracija į turnyrą |
| `tournament_created`, `tournament_started`, `tournament_completed`, `match_completed` | turnyro eiga |
| `comment_created`, `comments_expanded`, `follow`, `announcement_created` | įsitraukimas |
| `search` | paieškos užklausa (`query`, `properties.total`) |
| `data_export` | duomenų archyvo atsisiuntimas |

## Raportai (`/api/v1/reports/*`, administratoriui)

| Endpointas | Raportas | Šaltinis |
|---|---|---|
| `/overview` | DAU / WAU / MAU, įvykiai pagal tipą per 30 d. | ClickHouse |
| `/users/registrations?period=day\|week\|month` | Nauji vartotojai per laikotarpį | `events_daily` |
| `/tournaments/activity?period=` | Sukurti turnyrai, registracijos, sužaisti mačai | `events_daily` |
| `/tournaments/top` | Populiariausi turnyrai: peržiūros, unikalūs žiūrovai, registracijos, konversija | `events` + MongoDB |
| `/engagement/averages` | Vid. komandos dydis, turnyrai komandai, komentarai po turnyru / mačų / bendrai, sekėjai | MongoDB agregacijos |
| `/users/activity?groupBy=age\|segment` | Minutės per dieną ir veiksmai pagal amžių arba elgsenos segmentą | `events`, `user_activity_daily` |
| `/search/top-queries` | Populiariausios paieškos frazės, paieškos be rezultatų | `events` |
| `/matches/views-heatmap` | Mačų peržiūros pagal savaitės dieną ir valandą (Vilniaus laiku) | `events` |

Turnyro organizatorius mato savo turnyro statistiką: `GET /api/v1/tournaments/:id/stats`.

Elgsenos segmentas apskaičiuojamas iš vartotojo veiksmų laikotarpyje:
**organizatorius** (kūrė turnyrą) → **žaidėjas** (kūrė / prisijungė prie komandos, registravo komandą) →
**komentatorius** (komentavo) → **žiūrovas** (tik peržiūros).

Visi raportai saugomi Redis cache 5 min. (`X-Cache: HIT/MISS`).

## Pavyzdinė užklausa: aktyvumas pagal amžiaus grupę

```sql
SELECT age_group,
       count() AS users,
       round(avg(minutes_per_day), 1) AS avg_minutes
FROM (
  SELECT user_id,
         any(age_group) AS age_group,
         sum(duration_sec) / 60 / uniqExact(toDate(event_time)) AS minutes_per_day
  FROM events
  WHERE user_id != '' AND event_time > now() - INTERVAL 30 DAY
  GROUP BY user_id
)
GROUP BY age_group
ORDER BY age_group;
```

Peržiūrėti duomenis: `docker compose exec clickhouse clickhouse-client --user arenalt --password arenalt -d arenalt`.
