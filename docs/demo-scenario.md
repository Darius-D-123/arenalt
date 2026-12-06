# Demonstracijos scenarijus (3–4 min.)

**Pasiruošimas (prieš atsiskaitymą):**

```bash
docker compose up -d --build
docker compose exec backend npm run seed
```

Atsidarykite du naršyklės langus: įprastą ir inkognito (kad vienu metu būtų prisijungę du vartotojai).
Atskirame skirtuke – http://localhost:4000/api/docs.

| Laikas | Ką daryti | Ką sakyti |
|---|---|---|
| **0:00–0:30** | http://localhost:8080 – pradžios puslapis. Viršuje paieškoje įrašyti **„zalgir“** – parodyti automatinį užbaigimą, tada Enter. | „Pradžios puslapio suvestinė ateina iš Redis cache. Paieška – Elasticsearch su lietuvių kalbos analizatoriumi: „zalgiris turnyras“ randa „Žalgirio taurė“, toleruoja klaidas.“ |
| **0:30–1:15** | Prisijungti kaip **kapitonas / Demo123!**. Atidaryti **Turnyrai → Kauno LAN žiemos taurė → Tinklelis**. Paspausti pusfinalį su „Vilniaus Vilkai“, įvesti rezultatą **1 : 0** (arba 0 : 1, priklausomai nuo pusės) ir **Pranešti**. | „Tinklelis sugeneruotas automatiškai. Rezultatą praneša abu kapitonai; mačas saugomas Redis užraktu, kad du pranešimai vienu metu nesukurtų dviejų laimėtojų.“ |
| **1:15–1:45** | Atidaryti **ArenaLT CS2 Kalėdų turnyras** → viršuje pasirinkti „Vilniaus Vilkai“ → **Registruoti komandą**. Parodyti skirtuką **Komandos**. | „Registracija tikrina žaidimą, narių skaičių ir laisvas vietas – vietų skaičius saugomas Redis užraktu. Registracijos metu išsaugoma komandos sudėtis (embedded snapshot MongoDB).“ |
| **1:45–2:30** | Inkognito lange prisijungti kaip **organizatorius / Demo123!**. Atidaryti **Dota 2 Baltijos taurė → Valdymas → Generuoti tinklelį**, tada skirtuką **Tinklelis**. Atidaryti **LoL Žiemos lyga → Tinklelis**, paspausti mačą su žyma „ginčas“ → **Nustatyti galutinį rezultatą**. | „Tinklelis kuriamas MongoDB transakcijoje. Kai kapitonų rezultatai nesutampa, mačas tampa ginčijamu – moderatorius jį išsprendžia, laimėtojas automatiškai pereina į kitą raundą. Viskas fiksuojama moderavimo žurnale.“ |
| **2:30–3:15** | Atsijungti, prisijungti kaip **admin / Admin123!** → **Raportai**. Perjungti „Dienos / Savaitės / Mėnesiai“. Parodyti aktyvumą pagal amžių ir elgseną, šilumos žemėlapį. | „Kiekvienas veiksmas – peržiūra, komentaras, paieška, buvimas platformoje (heartbeat kas 60 s) – keliauja į ClickHouse. Raportai naudoja materializuotus vaizdus; rezultatai saugomi Redis 5 min.“ |
| **3:15–3:45** | **Lyderiai** (Redis sorted set). Tada **zaidejas** profilyje (arba bet kuris vartotojas **Mano profilis**) → **Atsisiųsti mano duomenis (ZIP)**. Swagger skirtuke parodyti endpointų grupes. | „Lyderių lentelė – Redis ZSET, atnaujinama pasibaigus mačui. Vartotojas gali atsisiųsti visų savo duomenų archyvą. API aprašyta OpenAPI 3 – 78 operacijos.“ |

## Atsarginiai demonstracijos momentai

- **X-Cache**: naršyklės DevTools → Network → `GET /api/v1/tournaments` – antraštė `X-Cache: MISS`, atnaujinus – `HIT`.
- **Privatus turnyras**: „Studentų CS2 lyga“ paieškoje nerodomas; organizatorius mato kvietimo kodą skirtuke **Valdymas**.
- **Komentavimo politika**: „LoL Lietuvos čempionatas“ – komentuoti gali tik dalyviai.
- **Kvietimai**: kapitonas komandos puslapyje mato laukiantį prašymą prisijungti – **Priimti**.
- **Redis**: `docker compose exec redis redis-cli KEYS '*'` – sesijos, cache, lyderių lentelės.
- **ClickHouse**: `SELECT event_type, count() FROM events GROUP BY event_type`.

Jei demonstracijos metu duomenys pasikeitė – `docker compose exec backend npm run seed` grąžina pradinę būseną.
