/**
 * Demonstraciniai duomenys: vartotojai, komandos, 13 turnyrų įvairiose būsenose, mačai, komentarai,
 * sekimai ir ~90 dienų analitikos įvykių ClickHouse duomenų bazėje.
 *
 * Paleidimas:  docker compose exec backend npm run seed     (vietoje: npm run seed:dev)
 * DĖMESIO: ištrina visus esamus duomenis.
 */
import bcrypt from 'bcryptjs';
import mongoose, { Types } from 'mongoose';
import { connectMongo, disconnectMongo } from '../db/mongo';
import { connectRedis, disconnectRedis, redis } from '../db/redis';
import { connectClickHouse, clickhouse, disconnectClickHouse } from '../db/clickhouse';
import { connectElastic } from '../db/elastic';
import { logger } from '../lib/logger';
import { clearSubscribers } from '../lib/events';
import {
  Announcement,
  Comment,
  Follow,
  Game,
  Match,
  Notification,
  Registration,
  Team,
  TeamInvitation,
  Tournament,
  User,
  syncMongoIndexes,
} from '../models';
import { applyJsonSchemaValidators } from '../models/validators';
import { uniqueSlug } from '../models/common';
import * as tournaments from '../services/tournament.service';
import * as matches from '../services/match.service';
import { createComment } from '../services/comment.service';
import { follow } from '../services/follow.service';
import { reindexAll } from '../services/search.service';
import { rebuildLeaderboards } from '../services/leaderboard.service';
import { ageGroup, ensureClickHouseSchema, insertBulk, type AnalyticsEvent } from '../services/analytics.service';
import type { Viewer } from '../services/access';

// ------------------------------------------------------------------ pagalbinės funkcijos
let seed = 20261205;
function rand() {
  // mulberry32 – atkartojami atsitiktiniai skaičiai
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
const shuffle = <T>(arr: T[]) => arr.map((x) => ({ x, k: rand() })).sort((a, b) => a.k - b.k).map((o) => o.x);
const chance = (p: number) => rand() < p;
const DAY = 86_400_000;
const NOW = Date.now();
const daysAgo = (d: number, hour = 18) => {
  const date = new Date(NOW - d * DAY);
  date.setHours(hour, 0, 0, 0);
  return date;
};
const weighted = <T>(items: [T, number][]) => {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [item, w] of items) {
    r -= w;
    if (r <= 0) return item;
  }
  return items[items.length - 1][0];
};

const FIRST = ['Mantas', 'Lukas', 'Jonas', 'Tomas', 'Matas', 'Dominykas', 'Nojus', 'Kajus', 'Rokas', 'Paulius', 'Karolis', 'Domantas', 'Augustas', 'Gustas', 'Ignas', 'Justas', 'Arnas', 'Deividas', 'Edvinas', 'Simas', 'Aistė', 'Gabija', 'Emilija', 'Austėja', 'Ugnė', 'Kamilė', 'Rūta', 'Miglė', 'Eglė', 'Greta', 'Andrius', 'Vytautas', 'Darius', 'Marius', 'Giedrius', 'Laura', 'Ieva', 'Monika', 'Viktorija', 'Žygimantas'];
const LAST_M = ['Kazlauskas', 'Petrauskas', 'Jankauskas', 'Stankevičius', 'Vasiliauskas', 'Žukauskas', 'Butkus', 'Paulauskas', 'Urbonas', 'Kavaliauskas', 'Rimkus', 'Navickas', 'Ramanauskas', 'Sabaliauskas', 'Mockus', 'Kairys', 'Baranauskas', 'Kriščiūnas', 'Lukoševičius', 'Šimkus'];
const toFemale = (last: string) => (last.endsWith('as') ? last.slice(0, -2) + 'aitė' : last.endsWith('us') ? last.slice(0, -2) + 'utė' : last.endsWith('is') ? last.slice(0, -2) + 'ytė' : last);
const FEMALE = new Set(['Aistė', 'Gabija', 'Emilija', 'Austėja', 'Ugnė', 'Kamilė', 'Rūta', 'Miglė', 'Eglė', 'Greta', 'Laura', 'Ieva', 'Monika', 'Viktorija']);
const NICK = ['shadow', 'blaze', 'frost', 'viper', 'ghost', 'nova', 'raptor', 'zenit', 'storm', 'pulse', 'onyx', 'drift', 'hawk', 'titan', 'spark', 'lynx', 'flux', 'rogue', 'ember', 'apex'];

const COMMENTS = [
  'Sėkmės visoms komandoms! 🔥', 'Laukiu finalo!', 'Kas transliuos šį turnyrą?', 'Puiki organizacija, ačiū!',
  'Vilkai šiemet nepralaimės 😎', 'Kada bus paskelbtas tvarkaraštis?', 'Prizinis fondas įspūdingas',
  'Pernai buvo stipresnės komandos', 'GG WP visiems', 'Tas pusfinalis buvo nerealus', 'Ar bus LAN finalas Kaune?',
  'Reikia daugiau tokių turnyrų Lietuvoje', 'Mūsų komanda pasiruošusi!', 'Teisėjavimas buvo sąžiningas',
  'Kokia žemėlapių rotacija?', 'Labai laukiam kito sezono', 'Šis mačas – sezono akcentas',
  'Kas laimės? Statau ant Ereliai', 'Nuostabus comeback antrame žemėlapyje', 'Ačiū organizatoriams už kantrybę',
];
const MATCH_COMMENTS = ['Koks clutch paskutiniame raunde!', 'GG', 'Tikėjausi daugiau iš favoritų', 'Puikus žaidimas abiejų komandų', 'Teisėjas turėtų peržiūrėti 2 žemėlapį', 'Šitas mačas ilgai atmintyje'];
const REPLIES = ['Sutinku!', 'Taip, transliacija Twitch kanale', 'Pažiūrėsim 😄', 'Tikrai taip', 'Tvarkaraštis jau skelbimuose', 'Ne visai sutinku, bet GG'];
const SEARCHES: [string, number][] = [
  ['cs2', 30], ['valorant', 18], ['vilkai', 14], ['kaunas lan', 12], ['zalgiris', 9], ['major', 11], ['lol', 10],
  ['dota', 6], ['rocket league', 5], ['fc 25', 5], ['turnyras', 9], ['vilnius', 8], ['ereliai', 6], ['baltic', 7],
  ['studentu lyga', 4], ['kaledu turnyras', 6], ['naujoku turnyras', 3], ['prizai', 3], ['fortnite', 10], ['apex legends', 7],
];

const hash = bcrypt.hashSync('Demo123!', 8);

// ------------------------------------------------------------------ valymas
async function reset() {
  logger.info('Valomi esami duomenys...');
  await mongoose.connection.db!.dropDatabase();
  await syncMongoIndexes();
  await applyJsonSchemaValidators();
  await redis.flushdb();
  await ensureClickHouseSchema();
  for (const table of ['events', 'events_daily', 'user_activity_daily']) {
    await clickhouse.command({ query: `TRUNCATE TABLE IF EXISTS ${table}` });
  }
}

// ------------------------------------------------------------------ žaidimai ir vartotojai
async function createGames() {
  const games = await Game.insertMany([
    { name: 'Counter-Strike 2', slug: 'cs2', genre: 'FPS', teamSize: 5, maxSubstitutes: 2, platforms: ['PC'], description: 'Taktinis 5v5 šaudyklės žaidimas.' },
    { name: 'Valorant', slug: 'valorant', genre: 'FPS', teamSize: 5, maxSubstitutes: 2, platforms: ['PC'], description: 'Taktinis herojų šaudyklės žaidimas.' },
    { name: 'League of Legends', slug: 'lol', genre: 'MOBA', teamSize: 5, maxSubstitutes: 2, platforms: ['PC'], description: '5v5 MOBA.' },
    { name: 'Dota 2', slug: 'dota2', genre: 'MOBA', teamSize: 5, maxSubstitutes: 2, platforms: ['PC'], description: '5v5 MOBA.' },
    { name: 'Rocket League', slug: 'rocket-league', genre: 'Sportas', teamSize: 3, maxSubstitutes: 1, platforms: ['PC', 'PS5', 'Xbox'], description: 'Futbolas su raketiniais automobiliais.' },
    { name: 'EA SPORTS FC 25', slug: 'ea-fc-25', genre: 'Sportas', teamSize: 1, maxSubstitutes: 0, platforms: ['PS5', 'Xbox', 'PC'], description: '1v1 futbolo simuliatorius.' },
  ]);
  return Object.fromEntries(games.map((g) => [g.slug, g]));
}

interface SeedUser {
  _id: Types.ObjectId;
  username: string;
  birthYear: number;
  createdAt: Date;
  kind: 'core' | 'fan';
}

async function createUsers() {
  const docs: Record<string, unknown>[] = [];
  const used = new Set<string>();
  const add = (u: Record<string, unknown>) => {
    used.add(String(u.username));
    docs.push({ passwordHash: hash, country: 'LT', ...u, email: `${u.username}@arenalt.lt` });
  };
  // Demonstracinės paskyros
  add({ username: 'admin', firstName: 'Administratorius', lastName: 'ArenaLT', birthYear: 1990, role: 'admin', passwordHash: bcrypt.hashSync('Admin123!', 8), createdAt: daysAgo(120), kind: 'core' });
  add({ username: 'organizatorius', firstName: 'Tomas', lastName: 'Petrauskas', birthYear: 1994, bio: 'Organizuoju e-sporto turnyrus Kaune ir Vilniuje.', createdAt: daysAgo(118), kind: 'core' });
  add({ username: 'kapitonas', firstName: 'Mantas', lastName: 'Kazlauskas', birthYear: 2002, bio: 'Vilniaus Vilkų kapitonas. AWP ir strategija.', createdAt: daysAgo(110), kind: 'core' });
  add({ username: 'zaidejas', firstName: 'Lukas', lastName: 'Jonaitis', birthYear: 2006, bio: 'Ieškau CS2 komandos, žaidžiu ir Valorant.', createdAt: daysAgo(80), kind: 'core' });

  // Aktyvūs žaidėjai (komandų nariai) ir žiūrovai
  for (let i = 0; i < 160; i++) {
    const kind = i < 95 ? 'core' : 'fan';
    const first = pick(FIRST);
    const last = FEMALE.has(first) ? toFemale(pick(LAST_M)) : pick(LAST_M);
    let username = `${pick(NICK)}${randInt(1, 99)}`;
    while (used.has(username)) username = `${pick(NICK)}${randInt(100, 999)}`;
    const birthYear = kind === 'core' ? weighted([[randInt(2009, 2011), 2], [randInt(2002, 2008), 6], [randInt(1992, 2001), 4], [randInt(1985, 1991), 1]]) : weighted([[randInt(2009, 2011), 2], [randInt(2002, 2008), 3], [randInt(1992, 2001), 3], [randInt(1982, 1991), 2], [randInt(1970, 1981), 1]]);
    const createdAt = kind === 'core' ? daysAgo(randInt(65, 120), randInt(9, 23)) : daysAgo(Math.floor(90 * (1 - Math.sqrt(rand()))), randInt(9, 23));
    add({ username, firstName: first, lastName: last, birthYear, createdAt, kind, country: chance(0.88) ? 'LT' : pick(['LV', 'EE', 'PL']) });
  }
  const kinds = new Map(docs.map((d) => [d.username, d.kind]));
  const created = (await User.insertMany(docs.map(({ kind: _k, ...d }) => d))) as unknown as {
    _id: Types.ObjectId;
    username: string;
    birthYear: number;
  }[];
  // createdAt nustatome tiesiogiai (Mongoose timestamps jį perrašytų)
  await User.collection.bulkWrite(created.map((u, i) => ({ updateOne: { filter: { _id: u._id }, update: { $set: { createdAt: docs[i].createdAt } } } })));
  return created.map((u, i) => ({
    _id: u._id,
    username: u.username,
    birthYear: u.birthYear,
    createdAt: docs[i].createdAt as Date,
    kind: kinds.get(u.username) as 'core' | 'fan',
  }));
}

// ------------------------------------------------------------------ komandos
const TEAM_NAMES: Record<string, [string, string][]> = {
  cs2: [['Vilniaus Vilkai', 'VLK'], ['Kauno Ereliai', 'KER'], ['Baltic Storm', 'BST'], ['Žalgirio Gaming', 'ZLG'], ['Klaipėdos Jūreiviai', 'KLJ'], ['Šiaulių Saulė', 'SAU'], ['Panevėžio Titanai', 'PTN'], ['Neris Esports', 'NER'], ['Gintaro Legionas', 'GTL'], ['Aukštaitijos Lokiai', 'ALK'], ['Trakų Riteriai', 'TRK'], ['Dzūkijos Vilkai', 'DZV']],
  valorant: [['Nemuno Šmėklos', 'NMS'], ['Vėtrų Medžiotojai', 'VTR'], ['Baltijos Žaibai', 'BZB'], ['Kuršių Nerija', 'KRN'], ['Neon Lituania', 'NEO'], ['Riga Riders', 'RGR'], ['Tallinn Titans', 'TLT'], ['Varšuva Vipers', 'WVP']],
  lol: [['Perkūno Kalvė', 'PRK'], ['Laumių Ratas', 'LAU'], ['Žemaitijos Kariai', 'ZMK'], ['Vilnius Nexus', 'VNX'], ['Ąžuolo Šaknys', 'AZS'], ['Gedimino Bokštas', 'GDB'], ['Mindaugo Karūna', 'MDK'], ['Vytauto Žirgai', 'VYZ']],
  dota2: [['Ancient Lietuva', 'ANC'], ['Radiant Riga', 'RAD'], ['Dire Daugava', 'DIR'], ['Roshan Baltic', 'RSH']],
  'rocket-league': [['Turbo Kaunas', 'TRB'], ['Nitro Vilnius', 'NTR'], ['Boost Klaipėda', 'BOO'], ['Aero Šiauliai', 'AER'], ['Raketa LT', 'RKT'], ['Drift Utena', 'DRF']],
  'ea-fc-25': [['Lukas FC', 'LFC'], ['Dominykas United', 'DUN'], ['Kajus City', 'KJC'], ['Rūta Rovers', 'RRV'], ['Ignas Athletic', 'IGA'], ['Gabija Galaxy', 'GBG'], ['Paulius Real', 'PRL'], ['Edvinas Inter', 'EDI']],
};

type Strength = Map<string, number>;

async function createTeams(games: Record<string, { _id: Types.ObjectId; teamSize: number }>, users: SeedUser[]) {
  const byName = new Map(users.map((u) => [u.username, u]));
  const core = users.filter((u) => u.kind === 'core' && !['admin', 'organizatorius', 'kapitonas', 'zaidejas'].includes(u.username));
  const strength: Strength = new Map();
  const teamsByGame: Record<string, { _id: Types.ObjectId; captain: Types.ObjectId; name: string; members: Types.ObjectId[] }[]> = {};

  for (const [slug, names] of Object.entries(TEAM_NAMES)) {
    const game = games[slug];
    const pool = shuffle(core);
    let cursor = 0;
    const take = () => pool[cursor++];
    teamsByGame[slug] = [];
    for (const [name, tag] of names) {
      const members: { user: Types.ObjectId; role: string; joinedAt: Date }[] = [];
      const captain: SeedUser = name === 'Vilniaus Vilkai' ? byName.get('kapitonas')! : take();
      const created = daysAgo(randInt(70, 100), randInt(10, 22));
      members.push({ user: captain._id, role: 'captain', joinedAt: created });
      for (let i = 1; i < game.teamSize; i++) members.push({ user: take()._id, role: 'player', joinedAt: new Date(created.getTime() + randInt(1, 5) * DAY) });
      if (name === 'Nemuno Šmėklos') members.push({ user: byName.get('zaidejas')!._id, role: 'substitute', joinedAt: daysAgo(70) });
      else if (game.teamSize > 1 && chance(0.5)) members.push({ user: take()._id, role: 'substitute', joinedAt: daysAgo(randInt(40, 60)) });
      if (game.teamSize > 1 && chance(0.25)) members.push({ user: take()._id, role: 'coach', joinedAt: daysAgo(randInt(40, 60)) });

      const team = await Team.create({
        name,
        tag,
        slug: uniqueSlug(name),
        game: game._id,
        captain: captain._id,
        members,
        region: ['Riga Riders', 'Radiant Riga', 'Dire Daugava'].includes(name) ? 'LV' : name === 'Tallinn Titans' ? 'EE' : name === 'Varšuva Vipers' ? 'PL' : 'LT',
        description: `${name} – ${chance(0.5) ? 'ambicinga komanda, siekianti Baltijos čempiono titulo' : 'draugų komanda, žaidžianti nuo mokyklos laikų'}.`,
        isRecruiting: name === 'Vilniaus Vilkai' ? true : chance(0.4),
      });
      await Team.collection.updateOne({ _id: team._id }, { $set: { createdAt: created } });
      // Stipresnės komandos dažniau laimi; Vilniaus Vilkai – favoritai
      strength.set(String(team._id), name === 'Vilniaus Vilkai' ? 9 : randInt(2, 10));
      teamsByGame[slug].push({ _id: team._id, captain: captain._id, name, members: members.map((m) => m.user) });

      // Žaidimo paskyros nariams
      for (const m of members) {
        await User.updateOne(
          { _id: m.user, 'gameAccounts.game': { $ne: game._id } },
          { $push: { gameAccounts: { game: game._id, nickname: `${pick(NICK)}_${tag.toLowerCase()}`, rank: pick(['Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Global Elite']) } } },
        );
      }
      // Kvietimų istorija (priimti kvietimai)
      await TeamInvitation.insertMany(
        members
          .filter((m) => m.role !== 'captain')
          .map((m) => ({ team: team._id, user: m.user, type: chance(0.7) ? 'invite' : 'request', status: 'accepted', createdBy: chance(0.7) ? captain._id : m.user, respondedBy: captain._id, respondedAt: m.joinedAt })),
      );
    }
  }
  return { teamsByGame, strength };
}

// ------------------------------------------------------------------ turnyrai
interface TournamentPlan {
  name: string;
  game: string;
  organizer: 'organizatorius' | 'random';
  teams: number;
  maxTeams: number;
  startDaysAgo: number; // neigiamas – ateityje
  state: 'completed' | 'in_progress' | 'registration_open' | 'registration_closed' | 'draft';
  bestOf?: number;
  finalBestOf?: number;
  location?: { type: 'online' | 'lan'; city?: string; venue?: string };
  prizes: number[];
  visibility?: 'public' | 'private';
  requiresApproval?: boolean;
  commentPolicy?: 'everyone' | 'participants' | 'nobody';
  includeVilkai?: boolean;
  pendingRegs?: number;
  tags?: string[];
  description: string;
  popularity: number;
}

const PLANS: TournamentPlan[] = [
  { name: 'ArenaLT CS2 Rudens taurė 2026', game: 'cs2', organizer: 'random', teams: 8, maxTeams: 8, startDaysAgo: 62, state: 'completed', bestOf: 1, finalBestOf: 3, prizes: [1000, 500, 250], includeVilkai: true, tags: ['rudens', 'online'], description: 'Sezono atidarymo turnyras 8 stipriausioms Lietuvos CS2 komandoms.', popularity: 6 },
  { name: 'Vilnius Major 2026', game: 'cs2', organizer: 'random', teams: 12, maxTeams: 16, startDaysAgo: 32, state: 'completed', bestOf: 3, finalBestOf: 5, location: { type: 'lan', city: 'Vilnius', venue: 'Siemens arena' }, prizes: [2000, 1000, 500], includeVilkai: true, tags: ['lan', 'major', 'vilnius'], description: 'Didžiausias metų CS2 LAN turnyras Vilniuje. 12 komandų, Bo3, finalas Bo5.', popularity: 10 },
  { name: 'Kauno LAN žiemos taurė', game: 'cs2', organizer: 'organizatorius', teams: 8, maxTeams: 8, startDaysAgo: 0, state: 'in_progress', bestOf: 1, finalBestOf: 3, location: { type: 'lan', city: 'Kaunas', venue: 'Žalgirio arena' }, prizes: [800, 400, 200], includeVilkai: true, tags: ['lan', 'kaunas', 'žiema'], description: 'Žiemos LAN turnyras Kaune. Ketvirtfinaliai jau sužaisti!', popularity: 9 },
  { name: 'ArenaLT CS2 Kalėdų turnyras', game: 'cs2', organizer: 'organizatorius', teams: 6, maxTeams: 16, startDaysAgo: -14, state: 'registration_open', bestOf: 1, finalBestOf: 3, prizes: [600, 300, 100], tags: ['kalėdos', 'online'], description: 'Šventinis turnyras visoms komandoms. Registracija atidaryta!', popularity: 7 },
  { name: 'Studentų CS2 lyga', game: 'cs2', organizer: 'organizatorius', teams: 3, maxTeams: 8, startDaysAgo: -21, state: 'registration_open', visibility: 'private', prizes: [200], tags: ['studentai'], description: 'Uždaras turnyras universitetų komandoms. Registracija – su kvietimo kodu.', popularity: 2 },
  { name: 'Baltic Valorant Cup', game: 'valorant', organizer: 'random', teams: 8, maxTeams: 8, startDaysAgo: 46, state: 'completed', bestOf: 1, finalBestOf: 3, prizes: [700, 350, 150], tags: ['baltic'], description: 'Baltijos šalių Valorant taurė.', popularity: 7 },
  { name: 'Valorant Naujų metų turnyras', game: 'valorant', organizer: 'organizatorius', teams: 3, maxTeams: 8, startDaysAgo: -25, state: 'registration_open', requiresApproval: true, pendingRegs: 2, prizes: [400, 200], tags: ['naujieji metai'], description: 'Registracijas tvirtina organizatorius.', popularity: 5 },
  { name: 'LoL Lietuvos čempionatas', game: 'lol', organizer: 'random', teams: 8, maxTeams: 8, startDaysAgo: 21, state: 'completed', bestOf: 1, finalBestOf: 5, prizes: [1200, 600, 300], commentPolicy: 'participants', tags: ['čempionatas'], description: 'Oficialus Lietuvos League of Legends čempionatas.', popularity: 8 },
  { name: 'LoL Žiemos lyga', game: 'lol', organizer: 'organizatorius', teams: 8, maxTeams: 8, startDaysAgo: 1, state: 'in_progress', bestOf: 1, finalBestOf: 3, prizes: [500, 250, 100], tags: ['lyga'], description: 'Savaitinė žiemos lyga. Vienas mačas laukia moderatoriaus sprendimo.', popularity: 6 },
  { name: 'Rocket League 3v3 Sprintas', game: 'rocket-league', organizer: 'random', teams: 6, maxTeams: 8, startDaysAgo: 11, state: 'completed', bestOf: 3, finalBestOf: 5, prizes: [300, 150], tags: ['3v3'], description: 'Greitas 3v3 turnyras vienos dienos formatu.', popularity: 4 },
  { name: 'EA FC 1v1 Iššūkis', game: 'ea-fc-25', organizer: 'random', teams: 8, maxTeams: 8, startDaysAgo: 5, state: 'completed', bestOf: 1, finalBestOf: 3, prizes: [150, 50], tags: ['1v1'], description: 'Kas geriausias FC žaidėjas Lietuvoje?', popularity: 4 },
  { name: 'EA FC savaitgalio turnyras', game: 'ea-fc-25', organizer: 'organizatorius', teams: 0, maxTeams: 16, startDaysAgo: -30, state: 'draft', prizes: [100], tags: ['savaitgalis'], description: 'Juodraštis – dar ruošiamas.', popularity: 1 },
  { name: 'Dota 2 Baltijos taurė', game: 'dota2', organizer: 'organizatorius', teams: 4, maxTeams: 4, startDaysAgo: -2, state: 'registration_closed', bestOf: 1, finalBestOf: 3, prizes: [400, 200], tags: ['baltic'], description: 'Registracija uždaryta – organizatorius gali generuoti tinklelį.', popularity: 4 },
];

const seriesScore = (bestOf: number, aWins: boolean): [number, number] => {
  const need = Math.ceil(bestOf / 2);
  const loser = randInt(0, need - 1);
  return aWins ? [need, loser] : [loser, need];
};

interface PlayedTournament {
  _id: Types.ObjectId;
  plan: TournamentPlan;
  gameId: string;
  createdAt: Date;
  startsAt: Date;
}

async function createTournaments(
  users: SeedUser[],
  games: Record<string, { _id: Types.ObjectId }>,
  teamsByGame: Awaited<ReturnType<typeof createTeams>>['teamsByGame'],
  strength: Strength,
) {
  const byName = new Map(users.map((u) => [u.username, u]));
  const v = (u: { _id: Types.ObjectId }): Viewer => ({ id: String(u._id), role: 'user' });
  const organizer = byName.get('organizatorius')!;
  const result: PlayedTournament[] = [];

  for (const plan of PLANS) {
    const org = plan.organizer === 'organizatorius' ? organizer : pick(users.filter((u) => u.kind === 'core' && u.username !== 'admin'));
    // Šiandien prasidėjęs turnyras – prieš 3 valandas
    const startsAt = plan.startDaysAgo === 0 ? new Date(Math.floor((NOW - 3 * 3600_000) / 3600_000) * 3600_000) : daysAgo(plan.startDaysAgo, 18);
    const t = await tournaments.createTournament(String(org._id), {
      name: plan.name,
      gameId: String(games[plan.game]._id),
      description: plan.description,
      rules: 'Turnyras vyksta pagal ArenaLT taisykles. Kapitonai rezultatą praneša per platformą per 30 min. po mačo. Ginčus sprendžia moderatoriai.',
      region: 'LT',
      bestOf: plan.bestOf ?? 1,
      finalBestOf: plan.finalBestOf ?? 3,
      maxTeams: plan.maxTeams,
      visibility: plan.visibility ?? 'public',
      requiresApproval: plan.requiresApproval ?? false,
      commentPolicy: plan.commentPolicy ?? 'everyone',
      startsAt,
      location: plan.location ?? { type: 'online' },
      prizes: plan.prizes.map((amount, i) => ({ place: i + 1, amount })),
      tags: plan.tags,
      openRegistration: plan.state !== 'draft',
    });
    const id = String(t._id);
    const orgViewer = v(org);
    const createdAt = new Date(Math.min(startsAt.getTime() - 20 * DAY, NOW - 2 * DAY));

    // Moderatorius – vienas iš aktyvių vartotojų
    if (plan.state !== 'draft' && chance(0.6)) {
      const mod = pick(users.filter((u) => u.kind === 'core' && String(u._id) !== String(org._id)));
      await tournaments.addModerator({ id: String(org._id), role: 'user' }, id, mod.username);
    }

    // Registracijos
    let pool = shuffle(teamsByGame[plan.game]);
    if (plan.includeVilkai) pool = [pool.find((x) => x.name === 'Vilniaus Vilkai')!, ...pool.filter((x) => x.name !== 'Vilniaus Vilkai')];
    else pool = pool.filter((x) => x.name !== 'Vilniaus Vilkai');
    const entrants = pool.slice(0, plan.teams);
    for (const team of entrants) {
      await tournaments.registerTeam({ id: String(team.captain), role: 'user' }, id, String(team._id), (t as { inviteCode?: string }).inviteCode);
    }
    if (plan.requiresApproval) {
      const regs = await Registration.find({ tournament: id, status: 'pending' }).lean();
      for (const r of regs.slice(0, Math.max(0, regs.length - (plan.pendingRegs ?? 0)))) {
        await tournaments.reviewRegistration(orgViewer, id, String(r._id), 'approved');
      }
    }
    // Registracijų laikas – prieš turnyrą
    const regs = await Registration.find({ tournament: id }).lean();
    for (const r of regs) {
      const at = new Date(Math.min(startsAt.getTime() - randInt(1, 14) * DAY - randInt(0, 12) * 3600_000, NOW - randInt(1, 48) * 3600_000));
      await Registration.collection.updateOne({ _id: r._id }, { $set: { createdAt: at, updatedAt: at } });
    }

    if (plan.state === 'registration_closed') await tournaments.changeStatus(orgViewer, id, 'registration_closed');

    if (plan.state === 'completed' || plan.state === 'in_progress') {
      await tournaments.generateBracket(orgViewer, id, chance(0.5) ? 'ranked' : 'random');
      await playMatches(id, plan, orgViewer, strength);
      await backdateMatches(id, startsAt, plan.state === 'completed');
    }
    await Tournament.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { createdAt } });
    result.push({ _id: new Types.ObjectId(id), plan, gameId: String(games[plan.game]._id), createdAt, startsAt });
    logger.info(`  turnyras: ${plan.name} (${plan.state}, ${entrants.length} komandos)`);
  }
  return result;
}

/** Sužaidžia mačus: abu kapitonai praneša rezultatą; kartais ginčas, kurį išsprendžia organizatorius */
async function playMatches(tournamentId: string, plan: TournamentPlan, orgViewer: Viewer, strength: Strength) {
  let roundLimit = Infinity;
  let maxMatches = Infinity;
  if (plan.state === 'in_progress') {
    roundLimit = 1;
    if (plan.game === 'lol') maxMatches = 2;
  }
  let played = 0;
  let leaveDispute = plan.state === 'in_progress' && plan.game === 'lol';

  for (;;) {
    const ready = await Match.find({ tournament: tournamentId, status: 'ready', round: { $lte: roundLimit } })
      .sort({ round: 1, position: 1 })
      .populate('teamA teamB', 'captain name')
      .lean();
    if (!ready.length || played >= maxMatches) break;
    for (const m of ready) {
      if (played >= maxMatches) break;
      const a = m.teamA as unknown as { _id: Types.ObjectId; captain: Types.ObjectId; name: string };
      const b = m.teamB as unknown as { _id: Types.ObjectId; captain: Types.ObjectId; name: string };
      const sa = strength.get(String(a._id)) ?? 5;
      const sb = strength.get(String(b._id)) ?? 5;
      // Kauno LAN ketvirtfinalyje Vilniaus Vilkai laimi (demonstracijai)
      const forceA = plan.state === 'in_progress' && a.name === 'Vilniaus Vilkai';
      const forceB = plan.state === 'in_progress' && b.name === 'Vilniaus Vilkai';
      const aWins = forceA ? true : forceB ? false : rand() < sa / (sa + sb);
      const [scoreA, scoreB] = seriesScore(m.bestOf, aWins);
      const capA: Viewer = { id: String(a.captain), role: 'user' };
      const capB: Viewer = { id: String(b.captain), role: 'user' };
      const id = String(m._id);

      if (chance(0.1) && plan.state === 'completed') {
        // Ginčas: antras kapitonas praneša priešingą rezultatą, organizatorius išsprendžia
        await matches.reportResult(capA, id, scoreA, scoreB);
        await matches.reportResult(capB, id, scoreB, scoreA);
        await matches.resolveMatch(orgViewer, id, scoreA, scoreB);
      } else {
        await matches.reportResult(capA, id, scoreA, scoreB);
        await matches.reportResult(capB, id, scoreA, scoreB);
      }
      played++;
    }
  }
  // LoL Žiemos lyga: vienas mačas paliekamas ginčui (demonstracijai)
  if (leaveDispute) {
    const m = await Match.findOne({ tournament: tournamentId, status: 'ready', round: 1 }).populate('teamA teamB', 'captain').lean();
    if (m) {
      const a = m.teamA as unknown as { captain: Types.ObjectId };
      const b = m.teamB as unknown as { captain: Types.ObjectId };
      await matches.reportResult({ id: String(a.captain), role: 'user' }, String(m._id), 1, 0);
      await matches.reportResult({ id: String(b.captain), role: 'user' }, String(m._id), 0, 1);
    }
    leaveDispute = false;
  }
}

/** Mačų ir turnyro laikai perkeliami į praeitį pagal turnyro pradžią */
async function backdateMatches(tournamentId: string, startsAt: Date, completed: boolean) {
  const ms = await Match.find({ tournament: tournamentId }).lean();
  for (const m of ms) {
    const scheduledAt = new Date(startsAt.getTime() + (m.round - 1) * 2 * 3600_000 + m.position * 15 * 60_000);
    const set: Record<string, unknown> = { scheduledAt };
    if (m.status === 'completed') set.completedAt = new Date(Math.min(scheduledAt.getTime() + randInt(35, 80) * 60_000, NOW - 60_000));
    await Match.collection.updateOne({ _id: m._id }, { $set: set });
  }
  const last = await Match.find({ tournament: tournamentId, status: 'completed' }).sort({ completedAt: -1 }).limit(1).lean();
  await Tournament.collection.updateOne(
    { _id: new Types.ObjectId(tournamentId) },
    { $set: { startedAt: startsAt, ...(completed && last[0] ? { completedAt: last[0].completedAt } : {}) } },
  );
}

// ------------------------------------------------------------------ komentarai, sekimai, skelbimai
async function createSocial(users: SeedUser[], played: PlayedTournament[]) {
  const commentEvents: AnalyticsEvent[] = [];
  const followEvents: AnalyticsEvent[] = [];
  const active = users.filter((u) => u.username !== 'admin');
  const commenters = shuffle(active).slice(0, 45);

  for (const t of played) {
    if (t.plan.state === 'draft' || t.plan.visibility === 'private') continue;
    const tournament = await Tournament.findById(t._id);
    if (!tournament) continue;
    const participants = (await Registration.find({ tournament: t._id, status: 'approved' }).lean()).flatMap((r) => r.roster.map((x) => x.user));
    const authorsPool = t.plan.commentPolicy === 'participants' ? users.filter((u) => participants.some((p) => String(p) === String(u._id))) : commenters;
    const window = [Math.max(t.createdAt.getTime(), NOW - 89 * DAY), Math.min(t.startsAt.getTime() + 2 * DAY, NOW - 3600_000)];

    const count = Math.round(t.plan.popularity * 1.5) + randInt(0, 4);
    for (let i = 0; i < count && authorsPool.length; i++) {
      const author = pick(authorsPool);
      const at = new Date(randInt(window[0], Math.max(window[0], window[1])));
      const c = await createComment({ id: String(author._id), role: 'user' }, { targetType: 'tournament', targetId: String(t._id), text: pick(COMMENTS) });
      await Comment.collection.updateOne({ _id: (c as { _id: Types.ObjectId })._id }, { $set: { createdAt: at } });
      commentEvents.push({ event_time: at, event_type: 'comment_created', user_id: String(author._id), age_group: ageGroup(author.birthYear, at), entity_type: 'comment', tournament_id: String(t._id), game_id: t.gameId });
      if (chance(0.4)) {
        const replier = pick(authorsPool);
        const rAt = new Date(at.getTime() + randInt(10, 600) * 60_000);
        const r = await createComment({ id: String(replier._id), role: 'user' }, { targetType: 'tournament', targetId: String(t._id), text: pick(REPLIES), parentId: String((c as { _id: Types.ObjectId })._id) });
        await Comment.collection.updateOne({ _id: (r as { _id: Types.ObjectId })._id }, { $set: { createdAt: rAt } });
        commentEvents.push({ event_time: rAt, event_type: 'comment_created', user_id: String(replier._id), age_group: ageGroup(replier.birthYear, rAt), entity_type: 'comment', tournament_id: String(t._id), game_id: t.gameId });
      }
    }
    // Mačų komentarai
    const ms = await Match.find({ tournament: t._id, status: 'completed', isBye: false }).lean();
    for (const m of ms) {
      if (!chance(0.45) || !authorsPool.length) continue;
      for (let k = 0; k < randInt(1, 3); k++) {
        const author = pick(authorsPool);
        const at = new Date(Math.min((m.completedAt ?? new Date()).getTime() + randInt(1, 180) * 60_000, NOW - 60_000));
        const c = await createComment({ id: String(author._id), role: 'user' }, { targetType: 'match', targetId: String(m._id), text: pick(MATCH_COMMENTS) });
        await Comment.collection.updateOne({ _id: (c as { _id: Types.ObjectId })._id }, { $set: { createdAt: at } });
        commentEvents.push({ event_time: at, event_type: 'comment_created', user_id: String(author._id), age_group: ageGroup(author.birthYear, at), entity_type: 'comment', tournament_id: String(t._id), game_id: t.gameId });
      }
    }
    // Sekėjai
    const followers = shuffle(active).slice(0, Math.round(t.plan.popularity * 2.2) + randInt(0, 5));
    for (const u of followers) {
      await follow({ id: String(u._id), role: 'user' }, 'tournament', String(t._id)).catch(() => undefined);
      const at = new Date(randInt(window[0], Math.max(window[0], window[1])));
      followEvents.push({ event_time: at, event_type: 'follow', user_id: String(u._id), age_group: ageGroup(u.birthYear, at), entity_type: 'follow', entity_id: String(t._id), tournament_id: String(t._id), game_id: t.gameId });
    }
    // Skelbimai
    if (t.plan.popularity >= 5) {
      await Announcement.create({
        tournament: t._id,
        author: tournament.organizer,
        title: t.plan.state === 'completed' ? 'Ačiū visiems dalyviams!' : 'Tvarkaraštis paskelbtas',
        body: t.plan.state === 'completed' ? 'Turnyras baigtas – sveikiname nugalėtojus. Prizai bus išmokėti per 14 dienų.' : 'Mačai prasideda 18:00. Kapitonai, prisijunkite 15 min. anksčiau.',
        pinned: true,
      });
    }
  }
  // Komandų sekimas
  const teams = await Team.find().select('_id game').lean();
  for (const u of shuffle(active).slice(0, 60)) {
    for (const team of shuffle(teams).slice(0, randInt(1, 3))) {
      await follow({ id: String(u._id), role: 'user' }, 'team', String(team._id)).catch(() => undefined);
    }
  }
  return [...commentEvents, ...followEvents];
}

/** Demonstracijai: laukiantis prašymas į Vilniaus Vilkus ir keli atmesti kvietimai */
async function createPendingInvitations(users: SeedUser[]) {
  const vilkai = await Team.findOne({ name: 'Vilniaus Vilkai' }).lean();
  if (!vilkai) return;
  const cs2Members = new Set((await Team.find({ game: vilkai.game }).select('members.user').lean()).flatMap((t) => t.members.map((m) => String(m.user))));
  const free = users.filter((u) => u.kind === 'fan' && !cs2Members.has(String(u._id)));
  const requester = free[0];
  if (requester) {
    await TeamInvitation.create({ team: vilkai._id, user: requester._id, type: 'request', status: 'pending', message: 'Sveiki! Žaidžiu CS2 jau 4 metus, rifler. Ar galiu prisijungti?', createdBy: requester._id });
  }
  for (const u of free.slice(1, 4)) {
    await TeamInvitation.create({ team: vilkai._id, user: u._id, type: 'invite', status: 'declined', createdBy: vilkai.captain, respondedBy: u._id, respondedAt: daysAgo(randInt(5, 30)) });
  }
}

// ------------------------------------------------------------------ analitikos įvykiai (ClickHouse)
async function generateAnalytics(users: SeedUser[], played: PlayedTournament[], socialEvents: AnalyticsEvent[]) {
  const events: AnalyticsEvent[] = [...socialEvents];
  const start = NOW - 90 * DAY;
  const push = (e: AnalyticsEvent) => {
    if (e.event_time.getTime() <= NOW) events.push(e);
  };
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const ag = (userId: string, at: Date) => ageGroup(userById.get(userId)?.birthYear, at);

  // Verslo įvykiai pagal MongoDB duomenis
  for (const u of users) push({ event_time: u.createdAt, event_type: 'user_registered', user_id: String(u._id), age_group: ageGroup(u.birthYear, u.createdAt), entity_type: 'user', entity_id: String(u._id) });
  const teams = await Team.find().lean();
  for (const t of teams) {
    const created = (t as unknown as { createdAt: Date }).createdAt;
    push({ event_time: created, event_type: 'team_created', user_id: String(t.captain), age_group: ag(String(t.captain), created), entity_type: 'team', entity_id: String(t._id), game_id: String(t.game) });
    for (const m of t.members.filter((x) => x.role !== 'captain')) {
      push({ event_time: m.joinedAt, event_type: 'team_joined', user_id: String(m.user), age_group: ag(String(m.user), m.joinedAt), entity_type: 'team', entity_id: String(t._id), game_id: String(t.game) });
    }
  }
  for (const t of played) {
    const doc = await Tournament.findById(t._id).lean();
    push({ event_time: t.createdAt, event_type: 'tournament_created', user_id: String(doc?.organizer), age_group: ag(String(doc?.organizer), t.createdAt), entity_type: 'tournament', entity_id: String(t._id), tournament_id: String(t._id), game_id: t.gameId });
    const regs = await Registration.find({ tournament: t._id }).lean();
    for (const r of regs) {
      const at = (r as unknown as { createdAt: Date }).createdAt;
      push({ event_time: at, event_type: 'team_registered', user_id: String(r.registeredBy), age_group: ag(String(r.registeredBy), at), entity_type: 'registration', entity_id: String(r._id), tournament_id: String(t._id), game_id: t.gameId });
    }
    if (doc?.startedAt) push({ event_time: doc.startedAt, event_type: 'tournament_started', user_id: String(doc.organizer), entity_type: 'tournament', entity_id: String(t._id), tournament_id: String(t._id), game_id: t.gameId });
    if (doc?.completedAt) push({ event_time: doc.completedAt, event_type: 'tournament_completed', entity_type: 'tournament', entity_id: String(t._id), tournament_id: String(t._id), game_id: t.gameId });
    const ms = await Match.find({ tournament: t._id, status: 'completed', isBye: false }).lean();
    for (const m of ms) push({ event_time: m.completedAt!, event_type: 'match_completed', entity_type: 'match', entity_id: String(m._id), tournament_id: String(t._id), game_id: t.gameId });
  }

  // Elgsenos segmentai ir peržiūrų taikiniai
  const organizers = new Set((await Tournament.find().select('organizer').lean()).map((t) => String(t.organizer)));
  const teamMembers = new Set(teams.flatMap((t) => t.members.map((m) => String(m.user))));
  const commenters = new Set(socialEvents.filter((e) => e.event_type === 'comment_created').map((e) => e.user_id));
  const visible = played.filter((t) => t.plan.visibility !== 'private' && t.plan.state !== 'draft');
  const allMatches = await Match.find({ status: 'completed', isBye: false }).select('tournament completedAt').lean();
  const gameOf = new Map(played.map((t) => [String(t._id), t.gameId]));
  const baseMinutes: Record<string, number> = { '13–17': 58, '18–24': 50, '25–34': 36, '35–44': 24, '45+': 16 };
  const viewsPerTournament = new Map<string, number>();

  for (const u of users) {
    const id = String(u._id);
    const segment = organizers.has(id) ? 1.25 : teamMembers.has(id) ? 1.1 : commenters.has(id) ? 1.0 : 0.65;
    const pActive = organizers.has(id) ? 0.55 : teamMembers.has(id) ? 0.45 : 0.22;
    const from = Math.max(start, u.createdAt.getTime());
    for (let day = from; day < NOW; day += DAY) {
      const date = new Date(day);
      const weekend = [0, 6].includes(date.getDay());
      if (!chance(pActive * (weekend ? 1.3 : 1))) continue;
      const group = ageGroup(u.birthYear, date);
      const minutes = Math.max(3, Math.round(baseMinutes[group] * segment * (0.4 + rand() * 1.2)));
      const session = new Date(date);
      session.setHours(weighted([[randInt(7, 11), 1], [randInt(12, 16), 3], [randInt(17, 22), 7], [23, 1]]), randInt(0, 59), 0, 0);
      const t0 = session.getTime();
      if (t0 > NOW) continue;
      const at = (offsetMin: number) => new Date(Math.min(t0 + offsetMin * 60_000, NOW));

      push({ event_time: at(0), event_type: 'user_login', user_id: id, age_group: group, entity_type: 'user', entity_id: id });
      for (let m = 1; m <= minutes; m++) push({ event_time: at(m), event_type: 'session_heartbeat', user_id: id, age_group: group, duration_sec: 60 });
      for (let k = 0; k < Math.ceil(minutes / 3); k++) push({ event_time: at(randInt(0, minutes)), event_type: 'page_view', user_id: id, age_group: group, entity_type: 'page', properties: { path: pick(['/', '/tournaments', '/teams', '/leaderboards', '/search', '/me']) } });

      const available = visible.filter((t) => t.createdAt.getTime() <= t0);
      for (let k = 0; k < Math.ceil(minutes / 6) && available.length; k++) {
        // Turnyrai populiariausi savaitę prieš ir po pradžios, vėliau domisi mažiau
        const recency = (x: PlayedTournament) => (Math.abs(x.startsAt.getTime() - t0) < 7 * DAY ? 4 : t0 > x.startsAt.getTime() + 7 * DAY ? 0.2 : 1);
        const t = weighted(available.map((x) => [x, x.plan.popularity * recency(x)] as [PlayedTournament, number]));
        push({ event_time: at(randInt(0, minutes)), event_type: 'tournament_view', user_id: id, age_group: group, entity_type: 'tournament', entity_id: String(t._id), tournament_id: String(t._id), game_id: t.gameId });
        viewsPerTournament.set(String(t._id), (viewsPerTournament.get(String(t._id)) ?? 0) + 1);
      }
      const recentMatches = allMatches.filter((m) => m.completedAt && m.completedAt.getTime() <= t0 && t0 - m.completedAt.getTime() < 10 * DAY);
      const evening = session.getHours() >= 18 || weekend;
      for (let k = 0; k < Math.ceil(minutes / (evening ? 6 : 12)) && recentMatches.length; k++) {
        const m = pick(recentMatches);
        push({ event_time: at(randInt(0, minutes)), event_type: 'match_view', user_id: id, age_group: group, entity_type: 'match', entity_id: String(m._id), tournament_id: String(m.tournament), game_id: gameOf.get(String(m.tournament)) });
      }
      for (let k = 0; k < Math.floor(minutes / 15); k++) push({ event_time: at(randInt(0, minutes)), event_type: 'team_view', user_id: id, age_group: group, entity_type: 'team', entity_id: String(pick(teams)._id) });
      if (chance(0.35)) {
        const q = weighted(SEARCHES);
        const zero = ['fortnite', 'apex legends'].includes(q);
        push({ event_time: at(randInt(0, minutes)), event_type: 'search', user_id: id, age_group: group, entity_type: 'search', query: q, properties: { q, type: 'all', total: zero ? 0 : randInt(1, 25) } });
      }
      if (chance(0.15)) push({ event_time: at(randInt(0, minutes)), event_type: 'comments_expanded', user_id: id, age_group: group, entity_type: 'comment' });
      if (chance(0.05)) push({ event_time: at(randInt(0, minutes)), event_type: 'profile_view', user_id: id, age_group: group, entity_type: 'user' });
    }
  }
  // Anoniminiai lankytojai
  for (let day = start; day < NOW; day += DAY) {
    for (let k = 0; k < randInt(5, 25); k++) {
      const t = pick(visible);
      const at = new Date(day + randInt(8, 23) * 3600_000);
      if (t.createdAt.getTime() <= at.getTime()) {
        push({ event_time: at, event_type: 'tournament_view', entity_type: 'tournament', entity_id: String(t._id), tournament_id: String(t._id), game_id: t.gameId });
        viewsPerTournament.set(String(t._id), (viewsPerTournament.get(String(t._id)) ?? 0) + 1);
      }
    }
  }

  events.sort((a, b) => a.event_time.getTime() - b.event_time.getTime());
  await insertBulk(events);
  // Peržiūrų skaitliukai MongoDB atitinka ClickHouse duomenis
  for (const [tid, views] of viewsPerTournament) await Tournament.updateOne({ _id: tid }, { $set: { 'counters.views': views } });
  return events.length;
}

// ------------------------------------------------------------------ main
async function main() {
  const started = Date.now();
  await connectMongo();
  await connectRedis();
  await connectClickHouse();
  await connectElastic();
  clearSubscribers(); // seed metu įvykiai nesiunčiami – analitika generuojama atskirai

  await reset();
  const games = await createGames();
  const users = await createUsers();
  logger.info(`Žaidimai: ${Object.keys(games).length}, vartotojai: ${users.length}`);
  const { teamsByGame, strength } = await createTeams(games, users);
  logger.info(`Komandos: ${Object.values(teamsByGame).flat().length}`);
  const played = await createTournaments(users, games, teamsByGame, strength);
  const social = await createSocial(users, played);
  await createPendingInvitations(users);
  // Senesni pranešimai pažymimi kaip perskaityti, paliekant naujausius
  await Notification.updateMany({}, { $set: { isRead: true } });
  const latest = await Notification.find().sort({ createdAt: -1 }).limit(150).select('_id').lean();
  await Notification.updateMany({ _id: { $in: latest.map((n) => n._id) } }, { $set: { isRead: false } });
  // Demonstracinėms paskyroms – po kelis neperskaitytus pranešimus
  for (const username of ['kapitonas', 'organizatorius', 'zaidejas']) {
    const u = users.find((x) => x.username === username)!;
    const mine = await Notification.find({ user: u._id }).sort({ createdAt: -1 }).limit(4).select('_id').lean();
    await Notification.updateMany({ _id: { $in: mine.map((n) => n._id) } }, { $set: { isRead: false } });
  }

  const eventCount = await generateAnalytics(users, played, social);
  logger.info(`ClickHouse įvykiai: ${eventCount}`);
  const counts = await reindexAll();
  await rebuildLeaderboards();
  // Seed metu sukurtas cache nebeaktualus (prenumeratoriai buvo išjungti)
  const stale = await redis.keys('cache*');
  if (stale.length) await redis.del(...stale);

  const summary = {
    users: await User.countDocuments(),
    teams: await Team.countDocuments(),
    tournaments: await Tournament.countDocuments(),
    registrations: await Registration.countDocuments(),
    matches: await Match.countDocuments(),
    comments: await Comment.countDocuments(),
    follows: await Follow.countDocuments(),
    notifications: await Notification.countDocuments(),
    clickhouseEvents: eventCount,
    elasticsearch: counts,
  };
  logger.info(`Seed baigtas per ${Math.round((Date.now() - started) / 1000)} s: ${JSON.stringify(summary)}`);
  console.log(`
  Demonstracinės paskyros:
    admin           / Admin123!   – administratorius (raportai)
    organizatorius  / Demo123!    – organizuoja Kauno LAN, Dota 2, Valorant NY turnyrus
    kapitonas       / Demo123!    – Vilniaus Vilkų (CS2) kapitonas
    zaidejas        / Demo123!    – žaidėjas be CS2 komandos
  `);

  await disconnectMongo();
  await disconnectRedis();
  await disconnectClickHouse();
  process.exit(0);
}

main().catch((err) => {
  logger.error('Seed nepavyko', err);
  process.exit(1);
});
