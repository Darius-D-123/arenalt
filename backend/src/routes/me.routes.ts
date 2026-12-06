import { Router } from 'express';
import { z } from 'zod';
import { FOLLOW_TARGETS } from '../models/Follow';
import { Registration, Team, Tournament } from '../models';
import { objectId, paged, pagination, parse } from '../lib/validate';
import { authenticate, currentUser, viewerOf } from '../middleware/auth';
import * as follows from '../services/follow.service';
import * as notifications from '../services/notification.service';
import { myInvitations } from '../services/team.service';
import { streamExport } from '../services/export.service';
import { rateLimit } from '../middleware/rateLimit';

/** Prisijungusio vartotojo kolekcijos: kvietimai, sekimai, pranešimai, turnyrai */
export const meRouter = Router();

meRouter.use(authenticate);

meRouter.get('/invitations', async (req, res) => {
  res.json(await myInvitations(currentUser(req).id));
});

meRouter.get('/follows', async (req, res) => {
  const { targetType } = parse(z.object({ targetType: z.enum(FOLLOW_TARGETS).optional() }), req.query);
  res.json(await follows.listMine(currentUser(req).id, targetType));
});

const followSchema = z.object({ targetType: z.enum(FOLLOW_TARGETS), targetId: objectId });

meRouter.post('/follows', async (req, res) => {
  const body = parse(followSchema, req.body);
  res.status(201).json(await follows.follow(viewerOf(req), body.targetType, body.targetId));
});

meRouter.delete('/follows/:targetType/:targetId', async (req, res) => {
  const p = parse(followSchema, req.params);
  await follows.unfollow(viewerOf(req), p.targetType, p.targetId);
  res.status(204).end();
});

meRouter.get('/notifications', async (req, res) => {
  const q = parse(pagination.extend({ unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }), req.query);
  const { items, total, unread } = await notifications.listMine(currentUser(req).id, Boolean(q.unread), q.page, q.limit);
  res.json({ ...paged(items, total, q.page, q.limit), unread });
});

meRouter.post('/notifications/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(objectId).max(100).optional() }), req.body ?? {});
  res.json(await notifications.markRead(currentUser(req).id, ids));
});

/** Turnyrai, kuriuos organizuoju / moderuoju, ir turnyrai, kuriuose dalyvauja mano komandos */
meRouter.get('/tournaments', async (req, res) => {
  const userId = currentUser(req).id;
  const myTeams = await Team.find({ 'members.user': userId }).select('_id').lean();
  const [managed, regs] = await Promise.all([
    Tournament.find({ $or: [{ organizer: userId }, { moderators: userId }] })
      .select('name slug status startsAt game organizer counters maxTeams visibility')
      .populate('game', 'name slug')
      .sort({ startsAt: -1 })
      .lean(),
    Registration.find({ team: { $in: myTeams.map((t) => t._id) }, status: { $in: ['pending', 'approved'] } })
      .populate({ path: 'tournament', select: 'name slug status startsAt game', populate: { path: 'game', select: 'name slug' } })
      .populate('team', 'name tag slug')
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  res.json({ managed, participating: regs });
});

/** FR13: duomenų archyvo atsisiuntimas (ZIP). Ribojama 3 kartais per 5 min. */
meRouter.get('/export', rateLimit({ prefix: 'export', limit: 3, windowSec: 300, by: 'user' }), async (req, res) => {
  await streamExport(currentUser(req).id, res);
});
