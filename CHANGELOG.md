# Pakeitimų žurnalas

Formatas pagal [Keep a Changelog](https://keepachangelog.com/), versijos pagal [SemVer](https://semver.org/).

## [0.1.0] – Projekto karkasas

### Pridėta
- Repozitorijos struktūra: `backend/`, `frontend/`, `docs/`.
- `docker-compose.yml` su MongoDB (replica set), Redis, ClickHouse, Elasticsearch, backend ir frontend.
- Backend karkasas (Express 5 + TypeScript): konfigūracija, prisijungimai prie visų DB, vieninga klaidų tvarkyklė.
- `GET /api/health` – visų duomenų bazių būsena.
- Frontend karkasas (React + Vite), rodantis sistemos būseną; nginx konfigūracija `/api` peradresavimui.
- Dokumentacija: funkciniai reikalavimai ir architektūra.
