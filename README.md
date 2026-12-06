# ArenaLT – e-sporto turnyrų platforma

Didelės apimties sistema, kurioje žaidėjai kuria komandas, organizatoriai rengia turnyrus,
o žiūrovai seka, komentuoja ir ieško. Projektas kuriamas dalimis (žr. `CHANGELOG.md`).

- Reikalavimai: [`docs/requirements.md`](docs/requirements.md)
- Architektūra: [`docs/architecture.md`](docs/architecture.md)
- Duomenų modelis: [`docs/data-model.md`](docs/data-model.md)
- Redis: [`docs/redis.md`](docs/redis.md)
- Paieška: [`docs/search.md`](docs/search.md)
- Analitika: [`docs/analytics.md`](docs/analytics.md)
- API: [`docs/api.md`](docs/api.md), Swagger UI – http://localhost:4000/api/docs

## Technologijos

- **Backend:** Node.js 22, Express 5, TypeScript
- **Frontend:** React 19, Vite, TypeScript
- **Operacinė DB:** MongoDB 7 (nereliacinė)
- **Cache, sesijos, užraktai:** Redis 7
- **Analitika:** ClickHouse 24
- **Pilno teksto paieška:** Elasticsearch 8

## Paleidimas

Reikia: Docker Desktop.

```bash
cp .env.example .env
docker compose up -d --build
```

- Frontend: http://localhost:8080
- API būsena: http://localhost:4000/api/health

## Kūrimo režimas (be Docker backend ir frontend)

```bash
docker compose up -d mongo redis clickhouse elasticsearch
cd backend && npm install && npm run dev
cd frontend && npm install && npm run dev   # http://localhost:5173
```
