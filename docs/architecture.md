# Sistemos architektūra

```mermaid
flowchart LR
    U[Naršyklė] -->|HTTP| FE[Frontend<br/>React + Vite<br/>nginx :8080]
    FE -->|REST /api/v1, JSON| BE[Backend<br/>Node.js + Express + TypeScript<br/>:4000]
    BE -->|Mongoose| M[(MongoDB<br/>operacinė DB)]
    BE -->|ioredis| R[(Redis<br/>cache, sesijos, užraktai,<br/>lyderių lentelės)]
    BE -->|HTTP, JSONEachRow| C[(ClickHouse<br/>analitiniai įvykiai)]
    BE -->|REST| E[(Elasticsearch<br/>pilno teksto paieška)]
```

## Komponentai

| Komponentas | Technologija | Paskirtis |
|---|---|---|
| Frontend | React 19, Vite, TypeScript | Vartotojo sąsaja. Su serveriu bendrauja tik per REST API. |
| Backend | Node.js, Express 5, TypeScript | REST API, verslo logika, teisių tikrinimas, duomenų sinchronizavimas. |
| MongoDB 7 | Dokumentinė DB | Pagrindiniai duomenys: vartotojai, komandos, turnyrai, mačai, komentarai ir kt. Vieno mazgo replica set leidžia naudoti transakcijas. |
| Redis 7 | Raktas–reikšmė | Cache sunkiems endpointams, sesijos, užraktai (registracija, rezultatai), prisijungimų ribojimas, lyderių lentelės (sorted set). |
| ClickHouse 24 | Stulpelinė analitinė DB | Vartotojų veiksmų įvykiai ir raportai (MergeTree + materializuoti vaizdai). |
| Elasticsearch 8 | Paieškos variklis | Turnyrų, komandų ir žaidėjų paieška su lietuvių kalbos analizatoriumi. |

## Kaip komponentai bendrauja

1. Naršyklė kreipiasi į frontend (nginx), kuris `/api/*` užklausas perduoda backend konteineriui.
2. Backend tikrina JWT raktą ir sesiją Redis, vykdo verslo logiką ir rašo į MongoDB.
3. Po kiekvieno svarbaus pakeitimo servisai paskelbia **domeno įvykį** (vidinė įvykių magistralė, `lib/events.ts`).
   Į įvykius reaguoja prenumeratoriai:
   - **cache** – išvalo pasenusius Redis cache raktus;
   - **paieška** – atnaujina dokumentą Elasticsearch indekse;
   - **analitika** – įrašo įvykį į ClickHouse (paketais kas 2 s).
4. Sunkių endpointų atsakymai saugomi Redis su TTL; atsakymo antraštė `X-Cache: HIT/MISS` rodo, ar duomenys paimti iš cache.

Toks sprendimas leidžia servisams nežinoti apie paiešką ir analitiką – naują prenumeratorių galima pridėti nekeičiant verslo logikos.
