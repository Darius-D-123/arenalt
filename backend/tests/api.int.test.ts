/**
 * Integraciniai testai: tikras Express app + MongoDB + Redis.
 * Paleidimas (kai veikia docker compose paslaugos):  npm run test:int
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { connectMongo, disconnectMongo } from '../src/db/mongo';
import { connectRedis, disconnectRedis, redis } from '../src/db/redis';
import { registerCacheSubscriber } from '../src/subscribers/cache.subscriber';
import { Comment, Follow, Game, Match, Notification, Registration, Team, TeamInvitation, Tournament, User, syncMongoIndexes } from '../src/models';

const app = createApp();
const suffix = Math.random().toString(36).slice(2, 7);
const created = { users: [] as string[], teams: [] as string[], tournaments: [] as string[], game: '' };

interface Account {
  id: string;
  token: string;
}

async function register(name: string): Promise<Account> {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ username: `${name}_${suffix}`, email: `${name}_${suffix}@test.lt`, password: 'Slaptas123', firstName: 'Testas', lastName: 'Testaitis', birthYear: 2000 });
  expect(res.status).toBe(201);
  created.users.push(res.body.user._id);
  return { id: res.body.user._id, token: res.body.accessToken };
}

const auth = (a: Account) => ({ Authorization: `Bearer ${a.token}` });

let org: Account;
const captains: Account[] = [];
const teams: string[] = [];

beforeAll(async () => {
  await connectMongo();
  await connectRedis();
  await syncMongoIndexes();
  // Kaip ir programoje: cache išvalomas pagal domeno įvykius
  registerCacheSubscriber();
  // Testai registruoja kelis vartotojus – išvalome ribojimo skaitliukus
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);

  const game = await Game.create({ name: `Test Game ${suffix}`, slug: `test-${suffix}`, genre: 'Test', teamSize: 1, maxSubstitutes: 0 });
  created.game = String(game._id);
  org = await register('org');
  for (let i = 0; i < 4; i++) {
    const c = await register(`cap${i}`);
    captains.push(c);
    const res = await request(app).post('/api/v1/teams').set(auth(c)).send({ name: `Komanda ${i} ${suffix}`, tag: `T${i}`, gameId: created.game });
    expect(res.status).toBe(201);
    teams.push(res.body._id);
    created.teams.push(res.body._id);
  }
});

afterAll(async () => {
  const tIds = created.tournaments;
  await Promise.all([
    Registration.deleteMany({ tournament: { $in: tIds } }),
    Match.deleteMany({ tournament: { $in: tIds } }),
    Comment.deleteMany({ tournament: { $in: tIds } }),
    Follow.deleteMany({ user: { $in: created.users } }),
    Notification.deleteMany({ user: { $in: created.users } }),
    TeamInvitation.deleteMany({ team: { $in: created.teams } }),
    Tournament.deleteMany({ _id: { $in: tIds } }),
    Team.deleteMany({ _id: { $in: created.teams } }),
    User.deleteMany({ _id: { $in: created.users } }),
    Game.deleteOne({ _id: created.game }),
  ]);
  await disconnectRedis();
  await disconnectMongo();
});

describe('autentifikacija', () => {
  it('neleidžia be rakto', async () => {
    const res = await request(app).get('/api/v1/users/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('grąžina profilį be slaptažodžio maišos', async () => {
    const res = await request(app).get('/api/v1/users/me').set(auth(org));
    expect(res.status).toBe(200);
    expect(res.body.passwordHash).toBeUndefined();
  });

  it('validacija grąžina laukų klaidas', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ username: 'x', email: 'blogas', password: '1' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.length).toBeGreaterThan(2);
  });
});

describe('turnyro eiga', () => {
  let tournamentId = '';

  it('organizatorius sukuria turnyrą ir komandos užsiregistruoja', async () => {
    const res = await request(app)
      .post('/api/v1/tournaments')
      .set(auth(org))
      .send({ name: `Testinis turnyras ${suffix}`, gameId: created.game, maxTeams: 4, startsAt: new Date(Date.now() + 86400_000).toISOString(), openRegistration: true });
    expect(res.status).toBe(201);
    tournamentId = res.body._id;
    created.tournaments.push(tournamentId);

    for (let i = 0; i < 4; i++) {
      const r = await request(app).post(`/api/v1/tournaments/${tournamentId}/registrations`).set(auth(captains[i])).send({ teamId: teams[i] });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('approved');
    }
    const dup = await request(app).post(`/api/v1/tournaments/${tournamentId}/registrations`).set(auth(captains[0])).send({ teamId: teams[0] });
    expect(dup.status).toBe(409);
  });

  it('kapitonas negali generuoti tinklelio', async () => {
    const res = await request(app).post(`/api/v1/tournaments/${tournamentId}/bracket`).set(auth(captains[0])).send({});
    expect(res.status).toBe(403);
  });

  it('sugeneruoja tinklelį, sužaidžia mačus ir užbaigia turnyrą', async () => {
    const res = await request(app).post(`/api/v1/tournaments/${tournamentId}/bracket`).set(auth(org)).send({ seeding: 'random' });
    expect(res.status).toBe(201);
    expect(res.body.rounds).toHaveLength(2);

    const captainOf = new Map(teams.map((t, i) => [t, captains[i]]));
    for (let round = 0; round < 2; round++) {
      const bracket = await request(app).get(`/api/v1/tournaments/${tournamentId}/bracket`);
      const ready = bracket.body.rounds[round].matches.filter((m: { status: string }) => m.status === 'ready');
      expect(ready.length).toBeGreaterThan(0);
      for (const m of ready) {
        const a = captainOf.get(m.teamA._id)!;
        const b = captainOf.get(m.teamB._id)!;
        const bo = m.bestOf;
        const score = { scoreA: Math.ceil(bo / 2), scoreB: 0 };
        expect((await request(app).post(`/api/v1/matches/${m._id}/report`).set(auth(a)).send(score)).status).toBe(200);
        const done = await request(app).post(`/api/v1/matches/${m._id}/report`).set(auth(b)).send(score);
        expect(done.body.status).toBe('completed');
      }
    }
    const t = await request(app).get(`/api/v1/tournaments/${tournamentId}`);
    expect(t.body.status).toBe('completed');
    expect(t.body.standings).toHaveLength(4);
    expect(t.body.standings[0].place).toBe(1);
    expect(t.body.winner).toBeTruthy();
  });

  it('komentaras ir sekimas tik vieną kartą', async () => {
    const c = await request(app).post('/api/v1/comments').set(auth(captains[1])).send({ targetType: 'tournament', targetId: tournamentId, text: 'GG!' });
    expect(c.status).toBe(201);
    const f1 = await request(app).post('/api/v1/me/follows').set(auth(captains[1])).send({ targetType: 'tournament', targetId: tournamentId });
    expect(f1.status).toBe(201);
    const f2 = await request(app).post('/api/v1/me/follows').set(auth(captains[1])).send({ targetType: 'tournament', targetId: tournamentId });
    expect(f2.status).toBe(409);
  });
});

describe('Redis užraktas registracijai', () => {
  it('lygiagrečiai registruojantis į 2 vietas patenka tik 2 komandos', async () => {
    const res = await request(app)
      .post('/api/v1/tournaments')
      .set(auth(org))
      .send({ name: `Užrakto testas ${suffix}`, gameId: created.game, maxTeams: 2, startsAt: new Date(Date.now() + 86400_000).toISOString(), openRegistration: true });
    created.tournaments.push(res.body._id);
    const results = await Promise.all(
      captains.map((c, i) => request(app).post(`/api/v1/tournaments/${res.body._id}/registrations`).set(auth(c)).send({ teamId: teams[i] })),
    );
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 201, 409, 409]);
    const t = await Tournament.findById(res.body._id).lean();
    expect(t?.counters?.registeredTeams).toBe(2);
  });
});

describe('sesija Redis', () => {
  it('atsijungus raktas iškart nebegalioja', async () => {
    const user = await register('logout');
    expect((await request(app).post('/api/v1/auth/logout').set(auth(user))).status).toBe(204);
    expect((await request(app).get('/api/v1/users/me').set(auth(user))).status).toBe(401);
  });
});
