# Pakeitimų žurnalas

Formatas pagal [Keep a Changelog](https://keepachangelog.com/), versijos pagal [SemVer](https://semver.org/).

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
