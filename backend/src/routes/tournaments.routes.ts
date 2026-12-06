import { Router } from 'express';
import { z } from 'zod';
import { REGIONS } from '../models/common';
import { TOURNAMENT_STATUSES } from '../models/Tournament';
import { objectId, paged, pagination, parse } from '../lib/validate';
import { authenticate, optionalAuth, viewerOf } from '../middleware/auth';
import * as tournaments from '../services/tournament.service';
import { cached, hashKey, sendCached } from '../lib/cache';
import { forbidden } from '../lib/errors';
import { isStaff } from '../services/access';
import { defaultRange, tournamentStats } from '../services/report.service';

export const tournamentsRouter = Router();

const listSchema = pagination.extend({
  game: z.string().optional(),
  status: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(TOURNAMENT_STATUSES)))
    .optional(),
  region: z.enum(REGIONS).optional(),
  q: z.string().max(80).optional(),
  mine: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  sort: z.enum(['startsAt', '-startsAt', '-createdAt', 'popular']).optional(),
});

tournamentsRouter.get('/', optionalAuth, async (req, res) => {
  const q = parse(listSchema, req.query);
  const load = async () => {
    const { items, total } = await tournaments.listTournaments(q, viewerOf(req));
    return paged(items, total, q.page, q.limit);
  };
  // Viešas sąrašas vienodas visiems – saugomas cache 30 s; „mano turnyrai“ – ne
  if (q.mine) {
    res.setHeader('X-Cache', 'BYPASS');
    res.json(await load());
    return;
  }
  sendCached(res, await cached(`tournaments:list:${hashKey(q)}`, 30, ['tournaments:list'], load));
});

const prizeSchema = z.object({
  place: z.number().int().min(1),
  amount: z.number().min(0),
  currency: z.string().length(3).optional(),
});

const baseSchema = z.object({
  name: z.string().min(3).max(80),
  gameId: objectId,
  description: z.string().max(5000).optional(),
  rules: z.string().max(10000).optional(),
  region: z.enum(REGIONS).optional(),
  bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
  finalBestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional(),
  maxTeams: z.number().int().min(2).max(64),
  visibility: z.enum(['public', 'private']).optional(),
  requiresApproval: z.boolean().optional(),
  commentPolicy: z.enum(['everyone', 'participants', 'nobody']).optional(),
  registrationClosesAt: z.coerce.date().optional(),
  startsAt: z.coerce.date(),
  location: z
    .object({
      type: z.enum(['online', 'lan']),
      venue: z.string().max(100).optional(),
      city: z.string().max(60).optional(),
    })
    .optional(),
  prizes: z.array(prizeSchema).max(16).optional(),
  tags: z.array(z.string().max(30)).max(10).optional(),
  openRegistration: z.boolean().optional(),
});

const createSchema = baseSchema.refine((v) => v.startsAt > new Date(), {
  message: 'Turnyro pradžia turi būti ateityje',
  path: ['startsAt'],
});

tournamentsRouter.post('/', authenticate, async (req, res) => {
  const body = parse(createSchema, req.body);
  res.status(201).json(await tournaments.createTournament(req.user!.id, body));
});

tournamentsRouter.get('/:slug', optionalAuth, async (req, res) => {
  const { code } = parse(z.object({ code: z.string().max(20).optional() }), req.query);
  res.json(await tournaments.getTournamentDetails(String(req.params.slug), viewerOf(req), code));
});

tournamentsRouter.patch('/:id', authenticate, async (req, res) => {
  const body = parse(baseSchema.partial(), req.body);
  res.json(await tournaments.updateTournament(viewerOf(req), String(req.params.id), body));
});

tournamentsRouter.delete('/:id', authenticate, async (req, res) => {
  await tournaments.deleteTournament(viewerOf(req), String(req.params.id));
  res.status(204).end();
});

tournamentsRouter.post('/:id/status', authenticate, async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(TOURNAMENT_STATUSES) }), req.body);
  res.json(await tournaments.changeStatus(viewerOf(req), String(req.params.id), status));
});

// --- moderatoriai
tournamentsRouter.post('/:id/moderators', authenticate, async (req, res) => {
  const { username } = parse(z.object({ username: z.string().min(3).max(24) }), req.body);
  res.status(201).json(await tournaments.addModerator(viewerOf(req), String(req.params.id), username));
});

tournamentsRouter.delete('/:id/moderators/:userId', authenticate, async (req, res) => {
  const { userId } = parse(z.object({ userId: objectId }), req.params);
  await tournaments.removeModerator(viewerOf(req), String(req.params.id), userId);
  res.status(204).end();
});

// --- registracijos
tournamentsRouter.get('/:id/registrations', optionalAuth, async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']).optional() }), req.query);
  res.json(await tournaments.listRegistrations(String(req.params.id), viewerOf(req), status));
});

tournamentsRouter.post('/:id/registrations', authenticate, async (req, res) => {
  const body = parse(z.object({ teamId: objectId, inviteCode: z.string().max(20).optional() }), req.body);
  res.status(201).json(await tournaments.registerTeam(viewerOf(req), String(req.params.id), body.teamId, body.inviteCode));
});

tournamentsRouter.patch('/:id/registrations/:regId', authenticate, async (req, res) => {
  const { regId } = parse(z.object({ regId: objectId }), req.params);
  const { status } = parse(z.object({ status: z.enum(['approved', 'rejected']) }), req.body);
  res.json(await tournaments.reviewRegistration(viewerOf(req), String(req.params.id), regId, status));
});

tournamentsRouter.delete('/:id/registrations/:regId', authenticate, async (req, res) => {
  const { regId } = parse(z.object({ regId: objectId }), req.params);
  res.json(await tournaments.withdrawRegistration(viewerOf(req), String(req.params.id), regId));
});

// --- tinklelis
tournamentsRouter.post('/:id/bracket', authenticate, async (req, res) => {
  const { seeding } = parse(z.object({ seeding: z.enum(['random', 'ranked']).default('random') }), req.body ?? {});
  res.status(201).json(await tournaments.generateBracket(viewerOf(req), String(req.params.id), seeding));
});

tournamentsRouter.get('/:id/bracket', optionalAuth, async (req, res) => {
  sendCached(res, await tournaments.getBracket(String(req.params.id), viewerOf(req)));
});

// --- skelbimai ir moderavimo žurnalas
tournamentsRouter.get('/:id/announcements', optionalAuth, async (req, res) => {
  res.json(await tournaments.listAnnouncements(String(req.params.id), viewerOf(req)));
});

tournamentsRouter.post('/:id/announcements', authenticate, async (req, res) => {
  const body = parse(
    z.object({ title: z.string().min(3).max(120), body: z.string().min(1).max(5000), pinned: z.boolean().optional() }),
    req.body,
  );
  res.status(201).json(await tournaments.createAnnouncement(viewerOf(req), String(req.params.id), body));
});

tournamentsRouter.delete('/:id/announcements/:announcementId', authenticate, async (req, res) => {
  const { announcementId } = parse(z.object({ announcementId: objectId }), req.params);
  await tournaments.deleteAnnouncement(viewerOf(req), String(req.params.id), announcementId);
  res.status(204).end();
});

tournamentsRouter.get('/:id/moderation-log', authenticate, async (req, res) => {
  res.json(await tournaments.moderationLog(String(req.params.id), viewerOf(req)));
});

/** Turnyro analitika organizatoriui ir moderatoriams (ClickHouse) */
tournamentsRouter.get('/:id/stats', authenticate, async (req, res) => {
  const t = await tournaments.loadTournament(String(req.params.id));
  if (!isStaff(t, viewerOf(req))) throw forbidden('Statistiką mato tik turnyro organizatorius ir moderatoriai');
  const q = parse(z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }), req.query);
  sendCached(res, await tournamentStats(t.id, defaultRange('day', q.from, q.to)));
});
