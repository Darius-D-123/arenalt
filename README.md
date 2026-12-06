# ArenaLT – e-sporto turnyrų platforma

Didelės apimties sistema, kurioje žaidėjai kuria e-sporto komandas, organizatoriai rengia turnyrus,
komandos registruojasi ir žaidžia pagal eliminacinį tinklelį, o žiūrovai seka, komentuoja ir ieško.
Visi vartotojų veiksmai kaupiami analitikai.

| | |
|---|---|
| **Backend** | Node.js 22, Express 5, TypeScript, REST API (78 operacijos) |
| **Frontend** | React 19, Vite, React Router, Recharts |
| **Operacinė DB** | MongoDB 7 (nereliacinė, 12 kolekcijų, transakcijos) |
| **Cache, sesijos, užraktai, lyderių lentelės** | Redis 7 |
| **Analitika** | ClickHouse 24 (MergeTree + materializuoti vaizdai) |
| **Pilno teksto paieška** | Elasticsearch 8 (lietuvių kalbos analizatorius) |

```mermaid
flowchart LR
    U[Naršyklė] --> FE[Frontend :8080]
    FE -->|REST /api/v1| BE[Backend :4000]
    BE --> M[(MongoDB)]
    BE --> R[(Redis)]
    BE --> C[(ClickHouse)]
    BE --> E[(Elasticsearch)]
```

## Funkcionalumas

- Registracija ir prisijungimas (JWT + sesijos Redis), profilis ir žaidimų paskyros.
- Komandos: kvietimai, prašymai prisijungti, narių vaidmenys, kapitono perdavimas; vienas žaidėjas – viena komanda žaidime.
- Turnyrai: vieši ir privatūs (kvietimo kodas), moderatoriai, registracija su patvirtinimu, Redis užraktas vietų skaičiui.
- Vienos eliminacijos tinklelis su „bye“, kapitonų rezultatų pranešimai, ginčai ir jų sprendimas, galutinės vietos.
- Komentarai su atsakymais ir komentavimo politika (visi / dalyviai / niekas), sekimas, pranešimai, skelbimai.
- Pilno teksto paieška su klaidų tolerancija ir automatiniu užbaigimu; lyderių lentelės.
- 8 analitikos raportai administratoriui ir turnyro statistika organizatoriui.
- Vartotojo duomenų archyvas (ZIP).

Išsamiai: [`docs/requirements.md`](docs/requirements.md).

## Paleidimas

Reikia: **Docker Desktop** (rekomenduojama skirti bent 4 GB atminties).

```bash
cp .env.example .env
docker compose up -d --build                  # pirmą kartą užtrunka kelias minutes
docker compose exec backend npm run seed      # demonstraciniai duomenys (~15 s)
```

| Adresas | Kas |
|---|---|
| http://localhost:8080 | Vartotojo sąsaja |
| http://localhost:4000/api/docs | Swagger UI (API dokumentacija) |
| http://localhost:4000/api/health | Visų duomenų bazių būsena |

### Demonstracinės paskyros

| Prisijungimas | Slaptažodis | Vaidmuo |
|---|---|---|
| `admin` | `Admin123!` | Administratorius – mato raportus |
| `organizatorius` | `Demo123!` | Organizuoja „Kauno LAN“, „LoL Žiemos lyga“, „Dota 2 Baltijos taurė“ ir kt. |
| `kapitonas` | `Demo123!` | „Vilniaus Vilkai“ (CS2) kapitonas, žaidžia „Kauno LAN“ pusfinalyje |
| `zaidejas` | `Demo123!` | Žaidėjas, neturintis CS2 komandos |

Seed sukuria 164 vartotojus, 6 žaidimus, 46 komandas, 13 turnyrų visose būsenose, ~220 komentarų
ir ~335 000 analitikos įvykių per 90 dienų. Demonstracijos scenarijus – [`docs/demo-scenario.md`](docs/demo-scenario.md).

## Kūrimo režimas

```bash
docker compose up -d mongo redis clickhouse elasticsearch
cd backend && npm install && npm run dev        # http://localhost:4000
npm run seed:dev
cd ../frontend && npm install && npm run dev    # http://localhost:5173
```

## Testai

```bash
cd backend
npm test            # vienetų testai (tinklelis, rezultatų validacija, amžiaus grupės)
npm run test:int    # integraciniai testai (reikia veikiančių MongoDB ir Redis)
```

## Projekto struktūra

```
arenalt/
├── docker-compose.yml
├── backend/
│   ├── openapi.yaml            # API specifikacija (OpenAPI 3)
│   ├── clickhouse/schema.sql   # analitikos schema
│   ├── src/
│   │   ├── db/                 # prisijungimai prie MongoDB, Redis, ClickHouse, Elasticsearch
│   │   ├── models/             # Mongoose schemos ir $jsonSchema validacija
│   │   ├── routes/             # REST maršrutai
│   │   ├── services/           # verslo logika
│   │   ├── subscribers/        # domeno įvykių prenumeratoriai: cache, paieška, analitika
│   │   ├── middleware/         # autentifikacija, ribojimas, klaidos
│   │   ├── lib/                # užraktai, cache, transakcijos, tinklelis, įvykių magistralė
│   │   └── scripts/            # seed, reindex
│   └── tests/
├── frontend/
│   └── src/ (pages, components, api.ts, auth.tsx)
└── docs/                       # reikalavimai, architektūra, duomenų modelis, Redis, paieška, analitika, API
```

## Naudingos komandos

```bash
docker compose exec redis redis-cli KEYS 'cache:*'
docker compose exec clickhouse clickhouse-client --user arenalt --password arenalt -d arenalt \
  -q "SELECT event_type, count() FROM events GROUP BY event_type ORDER BY 2 DESC"
curl "http://localhost:9200/arenalt_tournaments/_search?q=zalgiris&pretty"
docker compose exec backend npm run reindex     # Elasticsearch perindeksavimas
```

## Dokumentacija

- [Funkciniai reikalavimai](docs/requirements.md)
- [Architektūra](docs/architecture.md)
- [Duomenų modelis (MongoDB)](docs/data-model.md)
- [Redis](docs/redis.md)
- [Paieška (Elasticsearch)](docs/search.md)
- [Analitika (ClickHouse)](docs/analytics.md)
- [API](docs/api.md) ir Swagger UI – http://localhost:4000/api/docs
- [Demonstracijos scenarijus](docs/demo-scenario.md)
- [Pakeitimų žurnalas](CHANGELOG.md)
