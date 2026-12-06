import type { estypes } from '@elastic/elasticsearch';
import { elastic, indexName } from '../db/elastic';
import { Team, Tournament, User } from '../models';
import { logger } from '../lib/logger';
import { publish } from '../lib/events';

/**
 * Pilno teksto paieška (Elasticsearch).
 * Trys indeksai: tournaments, teams, players. Visuose yra laukas `name` su
 * lietuvių kalbos analizatoriumi ir `name.suggest` (search_as_you_type) automatiniam užbaigimui.
 */
export const INDEX = {
  tournaments: indexName('tournaments'),
  teams: indexName('teams'),
  players: indexName('players'),
};
export type SearchType = keyof typeof INDEX;

const settings: estypes.IndicesIndexSettings = {
  number_of_shards: 1,
  number_of_replicas: 0,
  analysis: {
    filter: {
      lt_stemmer: { type: 'stemmer', language: 'lithuanian' },
    },
    analyzer: {
      // Žodžių šaknys + lietuviškos raidės be diakritikų: „Žalgirio turnyrai“ randa „zalgiris turnyras“
      lt_text: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'lt_stemmer', 'asciifolding'] },
      // Be šaknų – tikslesniam vardų ir slapyvardžių atitikimui
      lt_folded: { type: 'custom', tokenizer: 'standard', filter: ['lowercase', 'asciifolding'] },
    },
  },
};

const nameField: estypes.MappingProperty = {
  type: 'text',
  analyzer: 'lt_text',
  fields: {
    folded: { type: 'text', analyzer: 'lt_folded' },
    suggest: { type: 'search_as_you_type', analyzer: 'lt_folded' },
    raw: { type: 'keyword' },
  },
};
const text: estypes.MappingProperty = { type: 'text', analyzer: 'lt_text' };
const folded: estypes.MappingProperty = { type: 'text', analyzer: 'lt_folded' };
const kw: estypes.MappingProperty = { type: 'keyword' };
const int: estypes.MappingProperty = { type: 'integer' };
const date: estypes.MappingProperty = { type: 'date' };

const mappings: Record<SearchType, estypes.MappingTypeMapping> = {
  tournaments: {
    properties: {
      name: nameField,
      slug: kw,
      description: text,
      tags: { type: 'text', analyzer: 'lt_text', fields: { raw: kw } },
      gameId: kw,
      gameName: { type: 'text', analyzer: 'lt_folded', fields: { raw: kw } },
      gameSlug: kw,
      organizer: folded,
      region: kw,
      status: kw,
      visibility: kw,
      locationType: kw,
      city: folded,
      startsAt: date,
      createdAt: date,
      prizePool: { type: 'float' },
      registeredTeams: int,
      maxTeams: int,
      views: int,
      followers: int,
    },
  },
  teams: {
    properties: {
      name: nameField,
      tag: folded,
      slug: kw,
      description: text,
      gameId: kw,
      gameName: { type: 'text', analyzer: 'lt_folded', fields: { raw: kw } },
      gameSlug: kw,
      region: kw,
      isRecruiting: { type: 'boolean' },
      members: folded,
      membersCount: int,
      matchesWon: int,
      tournamentsWon: int,
      createdAt: date,
    },
  },
  players: {
    properties: {
      name: nameField,
      fullName: { type: 'text', analyzer: 'lt_folded', fields: { suggest: { type: 'search_as_you_type', analyzer: 'lt_folded' } } },
      country: kw,
      bio: text,
      nicknames: folded,
      gameSlugs: kw,
      teams: folded,
      matchesWon: int,
      tournamentsWon: int,
      createdAt: date,
    },
  },
};

export async function ensureIndices() {
  for (const type of Object.keys(INDEX) as SearchType[]) {
    const index = INDEX[type];
    if (!(await elastic.indices.exists({ index }))) {
      await elastic.indices.create({ index, settings, mappings: mappings[type] });
      logger.info(`Sukurtas Elasticsearch indeksas ${index}`);
    }
  }
}

export async function recreateIndices() {
  for (const index of Object.values(INDEX)) {
    if (await elastic.indices.exists({ index })) await elastic.indices.delete({ index });
  }
  await ensureIndices();
}

// ------------------------------------------------------------ dokumentai

async function tournamentDoc(id: string) {
  const t = await Tournament.findById(id).populate('game', 'name slug').populate('organizer', 'username').lean();
  if (!t) return null;
  const game = t.game as unknown as { _id: unknown; name: string; slug: string };
  return {
    name: t.name,
    slug: t.slug,
    description: t.description,
    tags: t.tags,
    gameId: String(game?._id),
    gameName: game?.name,
    gameSlug: game?.slug,
    organizer: (t.organizer as unknown as { username: string })?.username,
    region: t.region,
    status: t.status,
    visibility: t.visibility,
    locationType: t.location?.type,
    city: t.location?.city,
    startsAt: t.startsAt,
    createdAt: t.createdAt,
    prizePool: (t.prizes ?? []).reduce((s, p) => s + (p.amount ?? 0), 0),
    registeredTeams: t.counters?.registeredTeams ?? 0,
    maxTeams: t.maxTeams,
    views: t.counters?.views ?? 0,
    followers: t.counters?.followers ?? 0,
  };
}

async function teamDoc(id: string) {
  const t = await Team.findById(id).populate('game', 'name slug').populate('members.user', 'username').lean();
  if (!t) return null;
  const game = t.game as unknown as { _id: unknown; name: string; slug: string };
  return {
    name: t.name,
    tag: t.tag,
    slug: t.slug,
    description: t.description,
    gameId: String(game?._id),
    gameName: game?.name,
    gameSlug: game?.slug,
    region: t.region,
    isRecruiting: t.isRecruiting,
    members: t.members.map((m) => (m.user as unknown as { username: string })?.username).filter(Boolean),
    membersCount: t.members.length,
    matchesWon: t.stats?.matchesWon ?? 0,
    tournamentsWon: t.stats?.tournamentsWon ?? 0,
    createdAt: t.createdAt,
  };
}

async function playerDoc(id: string) {
  const u = await User.findById(id).populate('gameAccounts.game', 'slug').lean();
  if (!u || u.isBlocked) return null;
  const teams = await Team.find({ 'members.user': u._id }).select('name').lean();
  return {
    name: u.username,
    fullName: `${u.firstName} ${u.lastName}`,
    country: u.country,
    bio: u.bio,
    nicknames: u.gameAccounts.map((a) => a.nickname),
    gameSlugs: u.gameAccounts.map((a) => (a.game as unknown as { slug: string })?.slug).filter(Boolean),
    teams: teams.map((t) => t.name),
    matchesWon: u.stats?.matchesWon ?? 0,
    tournamentsWon: u.stats?.tournamentsWon ?? 0,
    createdAt: u.createdAt,
  };
}

const builders: Record<SearchType, (id: string) => Promise<Record<string, unknown> | null>> = {
  tournaments: tournamentDoc,
  teams: teamDoc,
  players: playerDoc,
};

/** Atnaujina (arba ištrina, jei objekto nebėra) vieną dokumentą indekse */
export async function syncDocument(type: SearchType, id: string) {
  const doc = await builders[type](id);
  if (!doc) {
    await elastic.delete({ index: INDEX[type], id }, { ignore: [404] });
    return;
  }
  await elastic.index({ index: INDEX[type], id, document: doc });
}

/** Pilnas perindeksavimas iš MongoDB (bulk) */
export async function reindexAll() {
  await recreateIndices();
  const sources: [SearchType, () => Promise<{ _id: unknown }[]>][] = [
    ['tournaments', () => Tournament.find().select('_id').lean()],
    ['teams', () => Team.find().select('_id').lean()],
    ['players', () => User.find({ isBlocked: false }).select('_id').lean()],
  ];
  const counts: Record<string, number> = {};
  for (const [type, load] of sources) {
    const ids = (await load()).map((x) => String(x._id));
    const operations: object[] = [];
    for (const id of ids) {
      const doc = await builders[type](id);
      if (doc) operations.push({ index: { _index: INDEX[type], _id: id } }, doc);
    }
    if (operations.length) {
      const res = await elastic.bulk({ operations, refresh: true });
      if (res.errors) logger.warn(`Bulk indeksavimas (${type}) su klaidomis`);
    }
    counts[type] = operations.length / 2;
  }
  logger.info(`Elasticsearch perindeksuota: ${JSON.stringify(counts)}`);
  return counts;
}

/** Jei indeksai tušti, bet MongoDB yra duomenų (pvz. išvalytas ES tomas) – perindeksuojama fone */
export async function reindexIfEmpty() {
  const { count } = await elastic.count({ index: INDEX.tournaments });
  if (count === 0 && (await Tournament.estimatedDocumentCount()) > 0) {
    logger.info('Elasticsearch indeksai tušti – perindeksuojama...');
    await reindexAll();
  }
}

// ------------------------------------------------------------ paieška

export interface SearchParams {
  q?: string;
  type: SearchType | 'all';
  game?: string;
  status?: string[];
  region?: string;
  recruiting?: boolean;
  page: number;
  limit: number;
}

const FIELDS: Record<SearchType, string[]> = {
  tournaments: ['name^4', 'name.folded^3', 'tags^2', 'description', 'gameName^2', 'organizer', 'city'],
  teams: ['name^4', 'name.folded^3', 'tag^4', 'description', 'gameName^2', 'members'],
  players: ['name^4', 'fullName^3', 'nicknames^3', 'teams^2', 'bio'],
};

function buildQuery(type: SearchType, p: SearchParams): estypes.QueryDslQueryContainer {
  const filter: estypes.QueryDslQueryContainer[] = [];
  if (type === 'tournaments') {
    filter.push({ term: { visibility: 'public' } }); // privatūs turnyrai paieškoje nerodomi
    filter.push({ bool: { must_not: { term: { status: 'draft' } } } }); // juodraščiai taip pat
    if (p.status?.length) filter.push({ terms: { status: p.status } });
    if (p.region) filter.push({ term: { region: p.region } });
    if (p.game) filter.push({ term: { gameSlug: p.game } });
  }
  if (type === 'teams') {
    if (p.region) filter.push({ term: { region: p.region } });
    if (p.game) filter.push({ term: { gameSlug: p.game } });
    if (p.recruiting !== undefined) filter.push({ term: { isRecruiting: p.recruiting } });
  }
  if (type === 'players' && p.game) filter.push({ term: { gameSlugs: p.game } });

  const q = p.q?.trim();
  if (!q) return { bool: { filter, must: [{ match_all: {} }] } };
  return {
    bool: {
      filter,
      should: [
        // Apytikslė paieška – toleruoja rašybos klaidas
        { multi_match: { query: q, fields: FIELDS[type], type: 'best_fields', fuzziness: 'AUTO', prefix_length: 1 } },
        // Žodžio pradžia („vil“ → „Vilniaus“)
        { multi_match: { query: q, type: 'bool_prefix', fields: ['name.suggest', 'name.suggest._2gram', 'name.suggest._3gram'], boost: 2 } },
      ],
      minimum_should_match: 1,
    },
  };
}

const SORT_WITHOUT_QUERY: Record<SearchType, estypes.Sort> = {
  tournaments: [{ startsAt: 'desc' }],
  teams: [{ matchesWon: 'desc' }],
  players: [{ matchesWon: 'desc' }],
};

const AGGS: Record<SearchType, Record<string, estypes.AggregationsAggregationContainer>> = {
  tournaments: {
    games: { terms: { field: 'gameName.raw', size: 10 } },
    statuses: { terms: { field: 'status', size: 10 } },
    regions: { terms: { field: 'region', size: 10 } },
  },
  teams: {
    games: { terms: { field: 'gameName.raw', size: 10 } },
    regions: { terms: { field: 'region', size: 10 } },
  },
  players: {
    games: { terms: { field: 'gameSlugs', size: 10 } },
    countries: { terms: { field: 'country', size: 10 } },
  },
};

function toItems(hits: estypes.SearchHit<Record<string, unknown>>[]) {
  return hits.map((h) => ({ _id: h._id, score: h._score, ...h._source, highlight: h.highlight }));
}

function toFacets(aggs?: Record<string, estypes.AggregationsAggregate>) {
  const out: Record<string, { key: string; count: number }[]> = {};
  for (const [name, agg] of Object.entries(aggs ?? {})) {
    const buckets = (agg as estypes.AggregationsStringTermsAggregate).buckets as estypes.AggregationsStringTermsBucket[];
    out[name] = (buckets ?? []).map((b) => ({ key: String(b.key), count: b.doc_count }));
  }
  return out;
}

const totalOf = (t: estypes.SearchTotalHits | number | undefined) => (typeof t === 'number' ? t : t?.value ?? 0);

const highlight: estypes.SearchHighlight = {
  // encoder: html – originalus tekstas užkoduojamas, todėl <mark> galima saugiai rodyti naršyklėje
  encoder: 'html',
  pre_tags: ['<mark>'],
  post_tags: ['</mark>'],
  fields: { name: {}, description: { fragment_size: 120, number_of_fragments: 1 }, bio: {}, members: {}, nicknames: {} },
};

async function searchOne(type: SearchType, p: SearchParams) {
  const res = await elastic.search<Record<string, unknown>>({
    index: INDEX[type],
    query: buildQuery(type, p),
    from: (p.page - 1) * p.limit,
    size: p.limit,
    sort: p.q?.trim() ? undefined : SORT_WITHOUT_QUERY[type],
    highlight,
    aggs: AGGS[type],
    track_total_hits: true,
  });
  return { total: totalOf(res.hits.total), items: toItems(res.hits.hits), facets: toFacets(res.aggregations) };
}

export async function search(p: SearchParams, actorId?: string) {
  let result: Record<string, unknown>;
  let total: number;
  if (p.type === 'all') {
    // Bendra paieška: po kelis geriausius rezultatus iš kiekvieno indekso
    const small = { ...p, page: 1, limit: Math.min(p.limit, 5) };
    const [tournaments, teams, players] = await Promise.all([
      searchOne('tournaments', small),
      searchOne('teams', small),
      searchOne('players', small),
    ]);
    total = tournaments.total + teams.total + players.total;
    result = { type: 'all', q: p.q ?? '', total, tournaments, teams, players };
  } else {
    const one = await searchOne(p.type, p);
    total = one.total;
    result = { type: p.type, q: p.q ?? '', page: p.page, limit: p.limit, pages: Math.max(1, Math.ceil(one.total / p.limit)), ...one };
  }
  if (p.q?.trim()) {
    publish({ type: 'search.performed', actorId, entityType: 'search', data: { q: p.q.trim().toLowerCase(), type: p.type, total } });
  }
  return result;
}

/** Automatinis užbaigimas: vardo pradžia visuose trijuose indeksuose */
export async function suggest(q: string) {
  const res = await elastic.search<Record<string, unknown>>({
    index: Object.values(INDEX),
    size: 8,
    _source: ['name', 'slug', 'tag', 'gameName', 'status'],
    query: {
      bool: {
        must: [{ multi_match: { query: q, type: 'bool_prefix', fields: ['name.suggest', 'name.suggest._2gram', 'name.suggest._3gram'] } }],
        // Turnyrams – tik vieši ir ne juodraščiai
        must_not: [{ term: { visibility: 'private' } }, { term: { status: 'draft' } }],
      },
    },
  });
  const typeOf = (index: string) =>
    (Object.entries(INDEX).find(([, v]) => index.startsWith(v))?.[0] ?? 'tournaments') as SearchType;
  return res.hits.hits.map((h) => ({ type: typeOf(h._index), _id: h._id, ...h._source }));
}
