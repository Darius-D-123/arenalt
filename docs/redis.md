# Redis naudojimas

Redis naudojamas penkiems tikslams. Visi raktai turi prefiksą pagal paskirtį.

| Paskirtis | Raktas | Tipas | TTL | Kur naudojama |
|---|---|---|---|---|
| Sesija | `session:<sid>` | HASH `{userId, refreshHash, ip, userAgent, createdAt}` | 7 d. | `services/auth.service.ts` |
| Vartotojo sesijų sąrašas | `user:sessions:<userId>` | SET | – | blokuojant vartotoją ištrinamos visos sesijos |
| Užklausų ribojimas | `rl:login:<ip>`, `rl:register:<ip>`, `rl:comment:<userId>` | STRING (INCR) | lango trukmė | `middleware/rateLimit.ts` |
| Užraktas | `lock:tournament:<id>:registrations`, `lock:match:<id>`, `lock:team:<id>` | STRING (`SET NX PX`) | 10 s | `lib/lock.ts` |
| Cache | `cache:<raktas>` | STRING (JSON) | 30 s – 1 val. | `lib/cache.ts` |
| Cache žyma | `cachetag:<žyma>` | SET (cache raktų sąrašas) | ≥ 1 val. | išvalymui pagal žymą |
| Lyderių lentelė | `lb:<gameId>:teams`, `lb:<gameId>:players` | ZSET | – | `services/leaderboard.service.ts` |

## Sesijos

1. Prisijungus sukuriamas `sid` ir atsitiktinis atnaujinimo raktas; Redis saugoma tik jo SHA-256 maiša.
2. JWT prieigos rakte yra `sid`. Kiekvienos užklausos metu tikrinama `EXISTS session:<sid>` –
   todėl atsijungus ar administratoriui užblokavus vartotoją, raktas iškart nustoja galioti (nors JWT dar nepasibaigęs).
3. `POST /auth/refresh` pakeičia atnaujinimo raktą nauju (rotacija) – senas nebetinka.

## Užraktai

`SET lock:<key> <token> NX PX 10000` – užraktą gauna tik viena užklausa; kitos laukia (eksponentinis atidėjimas) iki 5 s.
Atrakinama Lua skriptu, kuris ištrina raktą tik jei token sutampa (kad nebūtų paleistas svetimas užraktas).

| Užraktas | Ką saugo |
|---|---|
| `tournament:<id>:registrations` | Kad nebūtų viršytas komandų skaičius, kai kelios komandos registruojasi vienu metu; tinklelio generavimas. |
| `match:<id>` | Kad du kapitonai, vienu metu pranešę rezultatą, nesukurtų dviejų laimėtojų. |
| `team:<id>` | Kad priimant kelis kvietimus vienu metu nebūtų viršytas narių skaičius. |

## Cache

| Endpointas | Raktas | TTL | Išvalymo žyma |
|---|---|---|---|
| `GET /games` | `games:list` | 1 val. | `games` |
| `GET /tournaments` (viešas sąrašas) | `tournaments:list:<užklausos maiša>` | 30 s | `tournaments:list` |
| `GET /tournaments/:id/bracket` | `bracket:<id>` | 5 min. | `tournament:<id>` |
| `GET /leaderboards/:game` | `leaderboard:<gameId>:<type>:<limit>` | 60 s | `leaderboard:<gameId>` |
| `GET /stats/overview` | `stats:overview` | 2 min. | `stats` |
| `GET /reports/*` (v0.7) | `report:<pavadinimas>:<parametrų maiša>` | 5 min. | `reports` |

Atsakymo antraštė **`X-Cache: HIT`** reiškia, kad duomenys paimti iš Redis, **`MISS`** – suskaičiuoti dabar.

Cache išvalomas automatiškai: servisai paskelbia domeno įvykį (pvz. `match.completed`), o
`subscribers/cache.subscriber.ts` išvalo susijusias žymas.

## Lyderių lentelės

Sorted set, kuriame balas = taškai: laimėtas mačas +3, laimėtas turnyras +10.
Pasibaigus mačui `ZINCRBY` padidina komandos ir jos žaidėjų balus; lentelė skaitoma `ZREVRANGE ... WITHSCORES`.
`POST /admin/leaderboards/rebuild` perskaičiuoja visas lenteles iš MongoDB.

Peržiūrėti duomenis: `docker compose exec redis redis-cli` → `KEYS *`, `ZREVRANGE lb:<gameId>:teams 0 9 WITHSCORES`.
