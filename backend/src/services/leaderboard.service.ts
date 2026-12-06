import { redis } from '../db/redis';
import { Game, Match, Registration, Team, Tournament, User } from '../models';
import { notFound } from '../lib/errors';
import { cached } from '../lib/cache';
import { logger } from '../lib/logger';

/**
 * Lyderių lentelės – Redis sorted set (ZSET):
 *   lb:<gameId>:teams    narys = komandos ID, balas = taškai
 *   lb:<gameId>:players  narys = vartotojo ID, balas = taškai
 * Laimėtas mačas = 3 taškai, laimėtas turnyras = +10 taškų.
 */
export const POINTS = { matchWin: 3, tournamentWin: 10 };

const key = (gameId: string, type: 'teams' | 'players') => `lb:${gameId}:${type}`;

export async function addMatchWin(gameId: string, teamId: string, userIds: string[]) {
  const multi = redis.multi().zincrby(key(gameId, 'teams'), POINTS.matchWin, teamId);
  for (const u of userIds) multi.zincrby(key(gameId, 'players'), POINTS.matchWin, u);
  await multi.exec();
}

export async function addTournamentWin(gameId: string, teamId: string, userIds: string[]) {
  const multi = redis.multi().zincrby(key(gameId, 'teams'), POINTS.tournamentWin, teamId);
  for (const u of userIds) multi.zincrby(key(gameId, 'players'), POINTS.tournamentWin, u);
  await multi.exec();
}

export async function getLeaderboard(gameSlug: string, type: 'teams' | 'players', limit: number) {
  const game = await Game.findOne({ slug: gameSlug }).lean();
  if (!game) throw notFound('Žaidimas');
  const gameId = String(game._id);

  return cached(`leaderboard:${gameId}:${type}:${limit}`, 60, [`leaderboard:${gameId}`], async () => {
    // ZREVRANGE ... WITHSCORES – didžiausi balai pirmi
    const flat = await redis.zrevrange(key(gameId, type), 0, limit - 1, 'WITHSCORES');
    const rows: { id: string; score: number }[] = [];
    for (let i = 0; i < flat.length; i += 2) rows.push({ id: flat[i], score: Number(flat[i + 1]) });
    const ids = rows.map((r) => r.id);

    if (type === 'teams') {
      const teams = await Team.find({ _id: { $in: ids } }).select('name tag slug region stats').lean();
      const byId = new Map(teams.map((t) => [String(t._id), t]));
      return {
        game: { _id: game._id, name: game.name, slug: game.slug },
        type,
        items: rows
          .filter((r) => byId.has(r.id))
          .map((r, i) => ({ rank: i + 1, score: r.score, team: byId.get(r.id) })),
      };
    }
    const users = await User.find({ _id: { $in: ids } }).select('username firstName lastName country stats').lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    return {
      game: { _id: game._id, name: game.name, slug: game.slug },
      type,
      items: rows
        .filter((r) => byId.has(r.id))
        .map((r, i) => ({ rank: i + 1, score: r.score, player: byId.get(r.id) })),
    };
  });
}

/** Perskaičiuoja visas lyderių lenteles iš MongoDB duomenų (naudojama seed skripte) */
export async function rebuildLeaderboards() {
  const [matches, tournaments, regs] = await Promise.all([
    Match.find({ status: 'completed', isBye: false }).select('tournament winner').lean(),
    Tournament.find({}).select('game status winner').lean(),
    Registration.find({ status: 'approved' }).select('tournament team roster.user').lean(),
  ]);
  const gameOf = new Map(tournaments.map((t) => [String(t._id), String(t.game)]));
  const rosterOf = new Map(regs.map((r) => [`${r.tournament}:${r.team}`, r.roster.map((x) => String(x.user))]));

  const existing = await redis.keys('lb:*');
  if (existing.length) await redis.del(...existing);

  const multi = redis.multi();
  for (const m of matches) {
    const gameId = gameOf.get(String(m.tournament));
    if (!gameId || !m.winner) continue;
    multi.zincrby(key(gameId, 'teams'), POINTS.matchWin, String(m.winner));
    for (const u of rosterOf.get(`${m.tournament}:${m.winner}`) ?? []) multi.zincrby(key(gameId, 'players'), POINTS.matchWin, u);
  }
  for (const t of tournaments) {
    if (t.status !== 'completed' || !t.winner) continue;
    const gameId = String(t.game);
    multi.zincrby(key(gameId, 'teams'), POINTS.tournamentWin, String(t.winner));
    for (const u of rosterOf.get(`${t._id}:${t.winner}`) ?? []) multi.zincrby(key(gameId, 'players'), POINTS.tournamentWin, u);
  }
  await multi.exec();
  logger.info(`Lyderių lentelės perskaičiuotos (${matches.length} mačai)`);
}
