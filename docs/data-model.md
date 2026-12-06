# Duomenų modelis (MongoDB)

Operacinė duomenų bazė – **MongoDB 7** (nereliacinė, dokumentinė). 12 kolekcijų.
Mongoose schemos yra `backend/src/models/`, papildoma DB lygio `$jsonSchema` validacija – `backend/src/models/validators.ts`.

## ER diagrama

```mermaid
erDiagram
    USER ||--o{ TEAM : "kapitonas"
    USER }o--o{ TEAM : "narys (members[])"
    GAME ||--o{ TEAM : "žaidimas"
    GAME ||--o{ TOURNAMENT : "žaidimas"
    USER ||--o{ TOURNAMENT : "organizatorius"
    USER }o--o{ TOURNAMENT : "moderatorius (moderators[])"
    TEAM ||--o{ TEAM_INVITATION : "kvietimai"
    USER ||--o{ TEAM_INVITATION : "kviečiamas / prašo"
    TOURNAMENT ||--o{ REGISTRATION : "registracijos"
    TEAM ||--o{ REGISTRATION : "dalyvauja"
    TOURNAMENT ||--o{ MATCH : "tinklelis"
    TEAM ||--o{ MATCH : "teamA / teamB"
    MATCH ||--o| MATCH : "nextMatch"
    TOURNAMENT ||--o{ COMMENT : "komentarai"
    MATCH ||--o{ COMMENT : "komentarai"
    COMMENT ||--o{ COMMENT : "atsakymai (parent)"
    USER ||--o{ COMMENT : "autorius"
    USER ||--o{ FOLLOW : "seka"
    USER ||--o{ NOTIFICATION : "gauna"
    TOURNAMENT ||--o{ ANNOUNCEMENT : "skelbimai"
    TOURNAMENT ||--o{ MODERATION_LOG : "žurnalas"

    USER {
        ObjectId _id
        string username UK
        string email UK
        string passwordHash
        string firstName
        string lastName
        int birthYear
        string role "user | admin"
        array gameAccounts "embedded"
        object stats "embedded"
    }
    GAME {
        ObjectId _id
        string name
        string slug UK
        int teamSize
        int maxSubstitutes
    }
    TEAM {
        ObjectId _id
        string name
        string tag
        string slug UK
        ObjectId game FK
        ObjectId captain FK
        array members "embedded: user, role, joinedAt"
        bool isRecruiting
        object stats "embedded"
    }
    TEAM_INVITATION {
        ObjectId _id
        ObjectId team FK
        ObjectId user FK
        string type "invite | request"
        string status "pending | accepted | declined | cancelled"
    }
    TOURNAMENT {
        ObjectId _id
        string name
        string slug UK
        ObjectId game FK
        ObjectId organizer FK
        array moderators "ObjectId[]"
        string status
        string visibility "public | private"
        string commentPolicy
        int maxTeams
        array prizes "embedded"
        object counters "embedded"
        array standings "embedded"
    }
    REGISTRATION {
        ObjectId _id
        ObjectId tournament FK
        ObjectId team FK
        array roster "embedded snapshot"
        string status
        int seed
        int placement
    }
    MATCH {
        ObjectId _id
        ObjectId tournament FK
        int round
        int position
        ObjectId teamA FK
        ObjectId teamB FK
        int scoreA
        int scoreB
        ObjectId winner FK
        ObjectId nextMatch FK
        array reports "embedded"
        string status
    }
    COMMENT {
        ObjectId _id
        string targetType "tournament | match"
        ObjectId targetId
        ObjectId tournament FK
        ObjectId author FK
        ObjectId parent FK
        string text
    }
    FOLLOW {
        ObjectId user FK
        string targetType "tournament | team | game"
        ObjectId targetId
    }
    NOTIFICATION {
        ObjectId user FK
        string type
        string title
        bool isRead
    }
    ANNOUNCEMENT {
        ObjectId tournament FK
        ObjectId author FK
        string title
        string body
    }
    MODERATION_LOG {
        ObjectId tournament FK
        ObjectId actor FK
        string action
    }
```

## Kolekcijos

| Kolekcija | Paskirtis | Svarbiausi indeksai |
|---|---|---|
| `users` | Vartotojai, žaidimų paskyros, statistika | `username` (unikalus), `email` (unikalus), `gameAccounts.game` |
| `games` | Žaidimų katalogas (CS2, Valorant ir kt.) | `slug` (unikalus) |
| `teams` | Komandos ir jų nariai | `slug` (unikalus), `{game, name}` (unikalus, be raidžių dydžio), **`{game, members.user}` (unikalus)** |
| `teaminvitations` | Kvietimai ir prašymai prisijungti | dalinis unikalus `{team, user}` kai `status = pending` |
| `tournaments` | Turnyrai, prizai, skaitliukai, galutinės vietos | `slug` (unikalus), `{status, startsAt}`, `{game, status, startsAt}`, `organizer`, `moderators` |
| `registrations` | Komandų registracijos į turnyrus | `{tournament, team}` (unikalus), `{tournament, status}`, `roster.user` |
| `matches` | Tinklelio mačai | `{tournament, round, position}` (unikalus), `{tournament, status}`, `teamA`, `teamB` |
| `comments` | Komentarai ir atsakymai | `{targetType, targetId, parent, createdAt}`, `{parent, createdAt}`, `{author, createdAt}` |
| `follows` | Sekimai | `{user, targetType, targetId}` (unikalus – sekti galima tik 1 kartą) |
| `notifications` | Pranešimai vartotojams | `{user, isRead, createdAt}`, **TTL** indeksas (ištrinami po 90 d.) |
| `announcements` | Turnyrų skelbimai | `{tournament, pinned, createdAt}` |
| `moderationlogs` | Moderavimo veiksmų žurnalas | `{tournament, createdAt}` |

## Įterpimas (embedding) ar nuoroda (referencing)?

| Ryšys | Sprendimas | Kodėl |
|---|---|---|
| Vartotojas → žaidimų paskyros | **Įterpta** | Mažas sąrašas, visada rodomas su profiliu. |
| Komanda → nariai | **Įterpta** (`members[]`) | ≤ 15 narių, skaitomi kartu su komanda; leidžia unikalų multikey indeksą „vienas žaidėjas – viena komanda žaidime“. |
| Turnyras → prizai, skaitliukai, vietos | **Įterpta** | Maži, keičiasi kartu su turnyru, nereikia atskirų užklausų. |
| Registracija → komandos sudėtis (roster) | **Įterpta (snapshot)** | Sudėtis registracijos momentu neturi keistis, net jei komanda vėliau pasikeis. |
| Mačas → kapitonų pranešimai | **Įterpta** | Daugiausia 2 pranešimai; tikrinami kartu su mačo būsena. |
| Turnyras → moderatoriai | **Nuorodų masyvas** | Keli ID, vartotojai gyvena savo kolekcijoje. |
| Turnyras → registracijos, mačai | **Nuoroda** | Gali būti daug (iki 64 komandų, 63 mačai), turi savo gyvavimo ciklą ir yra užklausiami atskirai. |
| Turnyras / mačas → komentarai | **Nuoroda** | Komentarų gali būti tūkstančiai – neribotas augimas viršytų 16 MB dokumento ribą; skaitomi puslapiais. |
| Komentaras → atsakymai | **Nuoroda** (`parent`) | Atsakymai išskleidžiami atskirai, todėl nereikia jų krauti kartu. |
| Mačas → kitas mačas | **Nuoroda** (`nextMatch`) | Tinklelio struktūra: laimėtojas perkeliamas į kitą mačą. |
| Vartotojas → sekimai, pranešimai | **Nuoroda** | Neribotas kiekis, puslapiuojama. |

## Denormalizacija

Kad sąrašai būtų greiti, kai kurie skaičiai saugomi dokumente ir atnaujinami atomiškai (`$inc`):
`tournaments.counters` (registruotos komandos, sekėjai, komentarai, peržiūros), `matches.counters`,
`users.stats` ir `teams.stats` (sužaisti / laimėti mačai ir turnyrai), `comments.repliesCount`.

## Transakcijos

MongoDB paleidžiama kaip vieno mazgo replica set, todėl naudojamos daugiadokumentės transakcijos:
- kvietimo priėmimas (narys pridedamas į komandą + kvietimas pažymimas priimtu);
- tinklelio generavimas (visi mačai + turnyro būsena);
- mačo patvirtinimas (rezultatas + laimėtojo perkėlimas + turnyro užbaigimas + statistika);
- turnyro ištrynimas (turnyras + registracijos + mačai + komentarai + skelbimai).
