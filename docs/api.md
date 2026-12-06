# API dokumentacija

- **Swagger UI:** http://localhost:4000/api/docs
- **OpenAPI 3 specifikacija:** [`backend/openapi.yaml`](../backend/openapi.yaml) (JSON – http://localhost:4000/api/openapi.json)
- Bazinis adresas: `http://localhost:4000/api/v1`; 78 operacijos, 14 grupių.

## Principai

| Tema | Sprendimas |
|---|---|
| Stilius | REST, JSON, resursų pavadinimai daugiskaita (`/tournaments/:id/registrations`) |
| Versijavimas | Prefiksas `/api/v1` |
| Autentifikacija | `Authorization: Bearer <JWT>`; sesija tikrinama Redis; `POST /auth/refresh` – rotacija |
| Teisės | Platformos (vartotojas / administratorius), komandos (kapitonas / narys), turnyro (organizatorius / moderatorius) |
| Validacija | zod schemos; klaida `400` su laukų sąrašu |
| Klaidų formatas | `{ "error": { "code": "CONFLICT", "message": "Nebėra laisvų vietų", "details": ... } }` |
| Puslapiavimas | `?page=&limit=` → `{ items, total, page, limit, pages }` |
| Cache | `X-Cache: HIT / MISS` antraštė (Redis) |
| Ribojimas | `429` + `Retry-After` (prisijungimas, registracija, komentarai, eksportas) |

## Endpointų grupės

| Grupė | Endpointai | Pagrindinės operacijos |
|---|---|---|
| Auth | 4 | registracija, prisijungimas, rakto atnaujinimas, atsijungimas |
| Vartotojai | 4 | mano profilis, žaidimų paskyros, viešas profilis |
| Žaidimai | 4 | katalogas (cache), administravimas |
| Komandos | 12 | CRUD, kvietimai, prašymai, nariai, kapitono perdavimas |
| Kvietimai | 3 | priimti, atmesti, atšaukti |
| Turnyrai | 13 | CRUD, būsenos, moderatoriai, skelbimai, žurnalas, statistika |
| Registracijos | 4 | registruoti, patvirtinti / atmesti, atšaukti |
| Tinklelis ir mačai | 5 | generuoti tinklelį, rezultatų pranešimai, ginčų sprendimas |
| Komentarai | 4 | sąrašas, atsakymai, kūrimas, šalinimas |
| Mano duomenys | 8 | kvietimai, sekimai, pranešimai, mano turnyrai, ZIP archyvas |
| Paieška | 2 | pilno teksto paieška, automatinis užbaigimas |
| Lyderių lentelės | 2 | lyderių lentelė, platformos suvestinė |
| Analitika | 10 | heartbeat, puslapių peržiūros, 8 raportai |
| Administravimas | 3 | vartotojų blokavimas, lyderių lentelių perskaičiavimas |

## Pavyzdys: komandos registracija į turnyrą

```http
POST /api/v1/tournaments/6b14.../registrations
Authorization: Bearer eyJhbGciOi...
Content-Type: application/json

{ "teamId": "6b14..." }
```

```http
HTTP/1.1 201 Created

{ "_id": "6b15...", "tournament": "6b14...", "team": "6b14...", "status": "approved",
  "roster": [ { "user": "6b14...", "username": "kapitonas", "role": "captain" }, ... ] }
```

Jei vietų nebėra:

```http
HTTP/1.1 409 Conflict

{ "error": { "code": "CONFLICT", "message": "Nebėra laisvų vietų" } }
```
