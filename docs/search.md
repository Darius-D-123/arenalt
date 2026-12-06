# Pilno teksto paieška (Elasticsearch)

## Indeksai

| Indeksas | Dokumentas | Paieškos laukai (svoris) |
|---|---|---|
| `arenalt_tournaments` | Turnyras | `name`^4, `name.folded`^3, `tags`^2, `gameName`^2, `description`, `organizer`, `city` |
| `arenalt_teams` | Komanda | `name`^4, `tag`^4, `name.folded`^3, `gameName`^2, `description`, `members` |
| `arenalt_players` | Žaidėjas | `name` (slapyvardis)^4, `fullName`^3, `nicknames`^3, `teams`^2, `bio` |

## Analizatoriai

```json
"analyzer": {
  "lt_text":   { "tokenizer": "standard", "filter": ["lowercase", "lt_stemmer", "asciifolding"] },
  "lt_folded": { "tokenizer": "standard", "filter": ["lowercase", "asciifolding"] }
},
"filter": { "lt_stemmer": { "type": "stemmer", "language": "lithuanian" } }
```

- **`lt_text`** – lietuvių kalbos šaknys + raidės be diakritikų: „Žalgirio turnyrai“ → `zalgir`, `turnyr`,
  todėl užklausa „zalgiris turnyras“ randa „Žalgirio taurė“ ir „Kauno turnyrai“.
- **`lt_folded`** – tik mažosios raidės ir diakritikų pašalinimas (vardams, slapyvardžiams).
- **`name.suggest`** – `search_as_you_type` laukas automatiniam užbaigimui („vil“ → „Vilnius Major“).

## Užklausa

```json
{
  "bool": {
    "filter": [ { "term": { "visibility": "public" } }, { "terms": { "status": ["registration_open"] } } ],
    "should": [
      { "multi_match": { "query": "vilnus majr", "fields": ["name^4", "..."], "fuzziness": "AUTO" } },
      { "multi_match": { "query": "vilnus majr", "type": "bool_prefix", "fields": ["name.suggest", "name.suggest._2gram", "name.suggest._3gram"] } }
    ],
    "minimum_should_match": 1
  }
}
```

- `fuzziness: AUTO` – toleruoja rašybos klaidas („vilnus majr“ → „Vilnius Major 2026“).
- Rezultatų paryškinimas (`<mark>`), puslapiavimas, faktai (agregacijos pagal žaidimą, būseną, regioną).
- Privatūs turnyrai indeksuojami, bet filtruojami (`visibility = public`), todėl paieškoje nerodomi.

## Sinchronizacija su MongoDB

`subscribers/search.subscriber.ts` klauso domeno įvykių ir atnaujina dokumentus:
turnyro sukūrimas / pakeitimas / registracijos → turnyro dokumentas; komandos pakeitimai → komandos ir jos narių dokumentai;
mačo pabaiga → komandų ir žaidėjų statistika.
Pilnas perindeksavimas: `docker compose exec backend npm run reindex`.
Jei paleidžiant serverį indeksai tušti, o MongoDB duomenų yra – perindeksuojama automatiškai.

## API

- `GET /api/v1/search?q=&type=all|tournaments|teams|players&game=&status=&region=&page=&limit=`
- `GET /api/v1/search/suggest?q=`
