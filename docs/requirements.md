# ArenaLT – e-sporto turnyrų platforma

## Sritis

ArenaLT – tai platforma, kurioje žaidėjai kuria e-sporto komandas, organizatoriai rengia turnyrus,
komandos registruojasi į turnyrus, žaidžia mačus pagal eliminacinį tinklelį ir praneša rezultatus.
Žiūrovai seka turnyrus ir komandas, komentuoja mačus, ieško turnyrų, komandų ir žaidėjų.
Visi vartotojų veiksmai kaupiami ir analizuojami.

## Vaidmenys

| Lygis | Vaidmuo | Ką gali |
|---|---|---|
| Platforma | Vartotojas | Kurti komandas ir turnyrus, sekti, komentuoti, ieškoti |
| Platforma | Administratorius | Valdyti žaidimų katalogą, blokuoti vartotojus, matyti raportus |
| Komanda | Kapitonas | Kviesti narius, tvirtinti prašymus, šalinti narius, registruoti komandą į turnyrą, pranešti rezultatą |
| Komanda | Žaidėjas / atsarginis / treneris | Būti komandos nariu, išeiti iš komandos |
| Turnyras | Organizatorius (savininkas) | Valdyti turnyrą, skirti moderatorius, generuoti tinklelį, ištrinti turnyrą |
| Turnyras | Moderatorius | Tvirtinti registracijas, spręsti ginčus, šalinti komentarus |

## Funkciniai reikalavimai

**FR1. Registracija ir prisijungimas.** Vartotojas registruojasi pateikdamas vardą, pavardę, gimimo metus,
el. paštą, slapyvardį ir slaptažodį. Prisijungus išduodamas prieigos raktas (JWT) ir atnaujinimo raktas;
sesija saugoma Redis, todėl atsijungus raktas iškart nustoja galioti. Prisijungimo bandymų skaičius ribojamas.

**FR2. Profilis.** Vartotojas gali redaguoti profilį ir pridėti žaidimų paskyras (žaidimas, slapyvardis žaidime, rangas).

**FR3. Komandos.** Vartotojas gali sukurti komandą konkrečiam žaidimui ir tampa jos kapitonu.
Kapitonas gali pakviesti narius, o vartotojai gali siųsti prašymą prisijungti (jei komanda ieško narių).
Kapitonas prašymus tvirtina arba atmeta, pakviestasis kvietimą priima arba atmeta.
Kapitonas gali pašalinti narį, pakeisti nario vaidmenį ir perduoti kapitono teises.
Komandoje gali būti ne daugiau nei `žaidėjų skaičius + atsarginiai` narių.
Vienas vartotojas tame pačiame žaidime gali priklausyti tik vienai komandai.

**FR4. Turnyrai.** Vartotojas gali sukurti turnyrą (žaidimas, formatas, maks. komandų skaičius, datos, prizai, taisyklės)
ir tampa jo organizatoriumi. Turnyras yra viešas (randamas paieškoje) arba privatus (paieškoje nerandamas,
registracijai reikalingas kvietimo kodas). Organizatorius gali paskirti moderatorius, keisti turnyro būseną
(juodraštis → registracija atidaryta → registracija uždaryta → vyksta → baigtas / atšauktas) ir ištrinti turnyrą, kol jis neprasidėjo.

**FR5. Registracija į turnyrą.** Komandos kapitonas registruoja komandą į turnyrą. Tikrinama, ar registracija atidaryta,
ar komandos žaidimas sutampa, ar komandoje pakanka žaidėjų, ar neviršytas vietų skaičius ir ar komanda dar neužsiregistravusi.
Vietų skaičiaus tikrinimas apsaugotas Redis užraktu, kad dvi komandos vienu metu negautų paskutinės vietos.
Jei turnyras reikalauja patvirtinimo, registraciją tvirtina organizatorius arba moderatorius.
Registracijos metu išsaugoma komandos sudėtis (roster).

**FR6. Turnyro tinklelis.** Organizatorius ar moderatorius uždaro registraciją ir sugeneruoja vienos eliminacijos tinklelį.
Komandos išdėstomos atsitiktinai arba pagal reitingą; jei komandų skaičius nėra 2 laipsnis, stipriausios komandos gauna „bye“.

**FR7. Mačų rezultatai.** Abiejų komandų kapitonai praneša mačo rezultatą. Jei rezultatai sutampa, mačas patvirtinamas ir
laimėtojas automatiškai pereina į kitą tinklelio mačą. Jei nesutampa – mačas tampa ginčijamu, ir jį sprendžia moderatorius.
Sužaidus finalą, turnyras baigiamas, nustatomos vietos, atnaujinama komandų ir žaidėjų statistika bei lyderių lentelės.

**FR8. Komentarai.** Vartotojai gali komentuoti turnyrus ir mačus bei atsakyti į komentarus, jei turi tam teisę.
Organizatorius nustato, kas gali komentuoti: visi, tik dalyviai, niekas. Komentaro autorius, moderatoriai ir
organizatorius gali komentarą pašalinti.

**FR9. Sekimas ir pranešimai.** Vartotojai gali sekti turnyrus, komandas ir žaidimus – tą patį objektą tik vieną kartą.
Sekėjai ir dalyviai gauna pranešimus apie svarbius įvykius (turnyras prasidėjo, mačas paruoštas, turnyras baigėsi, naujas skelbimas).
Organizatoriai gali skelbti turnyro naujienas (skelbimus).

**FR10. Paieška.** Vartotojai gali ieškoti turnyrų, komandų ir žaidėjų pilno teksto paieška (su klaidų tolerancija,
lietuvių kalbos šaknų atpažinimu ir automatiniu užbaigimu). Galima filtruoti pagal žaidimą, būseną ir regioną.
Privatūs turnyrai paieškoje nerodomi.

**FR11. Lyderių lentelės.** Kiekvienam žaidimui rodoma komandų ir žaidėjų lyderių lentelė pagal laimėtus mačus ir turnyrus.

**FR12. Analitika ir raportai.** Kaupiami visi vartotojų veiksmai: registracija, prisijungimas, buvimas platformoje,
turnyro ir mačo peržiūros, komentarai, komentarų išskleidimas, sekimai, registracijos į turnyrus, paieškos užklausos.
Pateikiami raportai:
- nauji vartotojai per laikotarpį (diena, savaitė, mėnuo);
- sukurti turnyrai, registracijos į turnyrus ir sužaisti mačai per laikotarpį;
- populiariausi turnyrai ir peržiūrų → registracijų konversija;
- vidutinis komandos dydis, vidutinis turnyrų skaičius komandai, vidutinis komentarų skaičius po turnyru, po mače ir bendrai;
- vartotojų aktyvumas (kiek minučių per dieną praleidžiama platformoje) pagal amžiaus grupę ir elgsenos segmentą
  (organizatorius, žaidėjas, komentatorius, žiūrovas);
- populiariausios paieškos frazės;
- mačų peržiūros pagal savaitės dieną ir valandą.

**FR13. Duomenų archyvas.** Vartotojas gali atsisiųsti savo duomenų archyvą (ZIP): profilis, komandos, kvietimai,
organizuoti turnyrai, registracijos, mačai, komentarai, sekimai ir pranešimai.

**FR14. Administravimas.** Administratorius gali kurti ir redaguoti žaidimų katalogą, blokuoti ir atblokuoti vartotojus.

## Nefunkciniai reikalavimai

- Serveris ir klientas bendrauja tik per REST API (`/api/v1`), API aprašyta OpenAPI 3 formatu.
- Operacinė duomenų bazė – nereliacinė MongoDB.
- Sunkūs endpointai (raportai, lyderių lentelės, turnyro tinklelis) saugomi Redis cache.
- Sesijos, užraktai ir užklausų ribojimas – Redis.
- Analitiniai įvykiai – ClickHouse, pilno teksto paieška – Elasticsearch.
- Visa sistema paleidžiama su `docker compose up`.
