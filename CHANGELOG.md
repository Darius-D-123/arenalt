# Pakeitimų žurnalas

Formatas pagal [Keep a Changelog](https://keepachangelog.com/), versijos pagal [SemVer](https://semver.org/).

## [1.0.0] – Demonstraciniai duomenys, testai, dokumentacija

### Pridėta
- `npm run seed` – demonstraciniai duomenys: 164 vartotojai, 6 žaidimai, 46 komandos, 13 turnyrų visose būsenose
  (baigti, vykstantys su ginču, registracija su patvirtinimu, privatus, juodraštis), mačai su kapitonų pranešimais,
  komentarai, sekimai, skelbimai, ~335 000 analitikos įvykių per 90 dienų, Elasticsearch indeksai ir lyderių lentelės.
- Demonstracinės paskyros: `admin`, `organizatorius`, `kapitonas`, `zaidejas`.
- Vienetų testai (Vitest): tinklelio generavimas, „best of“ rezultatų validacija, vietos, amžiaus grupės.
- Integraciniai testai (Supertest): autentifikacija, visa turnyro eiga, lygiagreti registracija su Redis užraktu, sesijos.
- Galutinis README, `docs/demo-scenario.md` (3–4 min. demonstracija).

### Pataisyta
- Juodraščiai matomi tik organizatoriui ir moderatoriams (nerodomi sąrašuose, paieškoje ir detalėse).
- Komandos puslapyje teisingai rodomi laimėti / pralaimėti mačai.
- Raporte „Įvykiai pagal tipą“ heartbeat įvykiai rodomi atskirai, kad grafikas būtų įskaitomas.
- Redis `dump.rdb` failai ignoruojami (`.gitignore`).

## [0.9.0] – Klientinė dalis (frontend)

### Pridėta
- React 19 + Vite + React Router + Recharts vartotojo sąsaja lietuvių kalba (tamsi tema).
- Puslapiai: pradžia (suvestinė, vykstantys ir atidaryti turnyrai), prisijungimas ir registracija, turnyrų sąrašas
  su filtrais ir kūrimo forma, turnyro puslapis (apžvalga, komandos, tinklelis, komentarai, valdymas organizatoriui),
  mačo puslapis (rezultatų pranešimas, ginčo sprendimas, komentarai), komandos (sąrašas, kūrimas, nariai, kvietimai),
  lyderių lentelės, paieška su paryškinimu ir faktais, profilis (žaidimų paskyros, kvietimai, ZIP archyvas),
  vieši profiliai, pranešimai, raportai administratoriui (grafikai, lentelės, šilumos žemėlapis).
- Paieškos laukas su automatiniu užbaigimu; heartbeat kas 60 s ir puslapių peržiūrų siuntimas analitikai.
- Automatinis prieigos rakto atnaujinimas gavus 401.

### Pataisyta
- Prizinis fondas skaičiuojamas serveryje (lean() užklausos neturi virtualių laukų).
- Paieškos paryškinimas naudoja `encoder: html`, todėl `<mark>` saugiai rodomas naršyklėje.

## [0.8.0] – Duomenų archyvas ir API dokumentacija

### Pridėta
- `GET /me/export` – vartotojo duomenų archyvas (ZIP srautu): profilis, komandos, kvietimai, turnyrai,
  registracijos, mačai, komentarai, sekimai, pranešimai ir README.txt. Ribojama Redis (3 kartai per 5 min.).
- Pilna OpenAPI 3 specifikacija `backend/openapi.yaml` (78 operacijos) su schemomis ir pavyzdžiais.
- Swagger UI `http://localhost:4000/api/docs`, specifikacija JSON formatu `/api/openapi.json`.
- `docs/api.md` – API principai ir endpointų grupės.

## [0.7.0] – Analitika ir raportai

### Pridėta
- ClickHouse lentelė `events` (MergeTree, particijos pagal mėnesį, TTL 2 m.) ir materializuoti vaizdai
  `events_daily`, `user_activity_daily` (SummingMergeTree); schema kuriama automatiškai (`backend/clickhouse/schema.sql`).
- Visi vartotojų veiksmai kaupiami per domeno įvykius ir įrašomi paketais kas 2 s.
- `POST /events/heartbeat` (laikas platformoje) ir `POST /events/page-view`.
- Raportai `/reports/*`: suvestinė (DAU/WAU/MAU), nauji vartotojai, turnyrų aktyvumas, populiariausi turnyrai ir konversija,
  vidurkiai (komandos dydis, turnyrai komandai, komentarai), vartotojų aktyvumas pagal amžių ir segmentą,
  populiariausios paieškos, mačų peržiūrų šilumos žemėlapis. Rezultatai saugomi Redis cache.
- `GET /tournaments/:id/stats` – turnyro statistika organizatoriui.
- `docs/analytics.md`.

## [0.6.0] – Pilno teksto paieška

### Pridėta
- Elasticsearch indeksai `tournaments`, `teams`, `players` su lietuvių kalbos analizatoriumi
  (šaknys + diakritikų pašalinimas) ir `search_as_you_type` laukais.
- `GET /search` – paieška su klaidų tolerancija, filtrais, paryškinimu, faktais ir puslapiavimu; privatūs turnyrai nerodomi.
- `GET /search/suggest` – automatinis užbaigimas.
- Automatinė sinchronizacija su MongoDB pagal domeno įvykius (`subscribers/search.subscriber.ts`).
- `npm run reindex` – pilnas perindeksavimas; automatinis perindeksavimas, jei indeksai tušti.
- `docs/search.md`.

## [0.5.0] – Redis cache ir lyderių lentelės

### Pridėta
- Cache su žymomis (`lib/cache.ts`): `GET /games`, `GET /tournaments`, `GET /tournaments/:id/bracket`,
  `GET /leaderboards/:game`, `GET /stats/overview`. Antraštė `X-Cache: HIT/MISS`.
- Automatinis cache išvalymas pagal domeno įvykius (`subscribers/cache.subscriber.ts`).
- Lyderių lentelės kiekvienam žaidimui (Redis sorted set): `GET /leaderboards/:game?type=teams|players`.
- Platformos suvestinė `GET /stats/overview`.
- `POST /admin/leaderboards/rebuild` – lentelių perskaičiavimas iš MongoDB.
- `docs/redis.md` – visų Redis raktų aprašas.

## [0.4.0] – Pagrindinis funkcionalumas

### Pridėta
- **Komandos** (`/teams`): kūrimas, redagavimas, ištrynimas, kvietimai ir prašymai prisijungti, narių šalinimas,
  vaidmenų keitimas, kapitono teisių perdavimas. Narių limitas ir taisyklė „vienas žaidėjas – viena komanda žaidime“.
- **Kvietimai** (`/invitations/:id/accept|decline|cancel`); priėmimas vykdomas transakcijoje su Redis užraktu.
- **Turnyrai** (`/tournaments`): kūrimas, sąrašas su filtrais, detalės su vartotojo teisėmis, redagavimas, būsenų keitimas,
  ištrynimas (kaskadiškai transakcijoje), moderatoriai, vieši ir privatūs turnyrai su kvietimo kodu.
- **Registracijos** į turnyrus su patvirtinimu; vietų skaičius saugomas Redis užraktu (`lock:tournament:<id>:registrations`).
- **Tinklelis**: vienos eliminacijos tinklelio generavimas (atsitiktinis arba pagal reitingą, „bye“ stipriausioms komandoms).
- **Mačai** (`/matches`): kapitonų rezultatų pranešimai, ginčai, moderatoriaus sprendimas, laimėtojo perkėlimas,
  turnyro užbaigimas su galutinėmis vietomis ir statistikos atnaujinimu (viskas vienoje transakcijoje).
- **Komentarai** (`/comments`) turnyrams ir mačams su atsakymais ir komentavimo politika (visi / dalyviai / niekas).
- **Sekimas** ir **pranešimai** (`/me/follows`, `/me/notifications`), turnyrų skelbimai, moderavimo žurnalas.

## [0.3.0] – Autentifikacija ir vartotojai

### Pridėta
- Registracija ir prisijungimas (`/api/v1/auth/register`, `/login`, `/refresh`, `/logout`).
- JWT prieigos raktas + atnaujinimo raktas su rotacija; sesijos saugomos Redis (`session:<sid>`, `user:sessions:<userId>`),
  todėl atsijungus ar užblokavus vartotoją raktas iškart nustoja galioti.
- Prisijungimo ir registracijos bandymų ribojimas su Redis (`rl:*`).
- Profilis: `GET/PATCH /users/me`, žaidimų paskyros `PUT /users/me/game-accounts`, viešas profilis `GET /users/:username`.
- Žaidimų katalogas `GET /games` (kurti ir redaguoti gali administratorius).
- Administravimas: vartotojų sąrašas ir blokavimas `/admin/users`.
- Vidinė domeno įvykių magistralė (`lib/events.ts`) ir vieninga zod validacija.

## [0.2.0] – Duomenų modelis

### Pridėta
- 12 MongoDB kolekcijų su Mongoose schemomis: `users`, `games`, `teams`, `teaminvitations`, `tournaments`,
  `registrations`, `matches`, `comments`, `follows`, `notifications`, `announcements`, `moderationlogs`.
- Indeksai: unikalūs, sudėtiniai, daliniai (partial), multikey ir TTL; suderinami paleidžiant serverį.
- DB lygio `$jsonSchema` validacija svarbiausioms kolekcijoms.
- `docs/data-model.md`: ER diagrama (Mermaid), kolekcijų aprašai, įterpimo / nuorodų sprendimai.

## [0.1.0] – Projekto karkasas

### Pridėta
- Repozitorijos struktūra: `backend/`, `frontend/`, `docs/`.
- `docker-compose.yml` su MongoDB (replica set), Redis, ClickHouse, Elasticsearch, backend ir frontend.
- Backend karkasas (Express 5 + TypeScript): konfigūracija, prisijungimai prie visų DB, vieninga klaidų tvarkyklė.
- `GET /api/health` – visų duomenų bazių būsena.
- Frontend karkasas (React + Vite), rodantis sistemos būseną; nginx konfigūracija `/api` peradresavimui.
- Dokumentacija: funkciniai reikalavimai ir architektūra.
