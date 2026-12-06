import { Router } from 'express';
import { z } from 'zod';
import { idParam, paged, pagination, parse } from '../lib/validate';
import { authenticate, requireAdmin } from '../middleware/auth';
import * as users from '../services/user.service';
import { rebuildLeaderboards } from '../services/leaderboard.service';
import { invalidateTags } from '../lib/cache';

export const adminRouter = Router();

adminRouter.use(authenticate, requireAdmin);

adminRouter.get('/users', async (req, res) => {
  const q = parse(pagination.extend({ q: z.string().max(60).optional() }), req.query);
  const { items, total } = await users.listUsers(q.q, q.page, q.limit);
  res.json(paged(items, total, q.page, q.limit));
});

/** Užblokavus vartotoją ištrinamos visos jo sesijos Redis – jis iškart atjungiamas */
adminRouter.patch('/users/:id/block', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { blocked } = parse(z.object({ blocked: z.boolean() }), req.body);
  res.json(await users.setBlocked(id, blocked));
});

/** Lyderių lentelių perskaičiavimas iš MongoDB (jei Redis duomenys buvo prarasti) */
adminRouter.post('/leaderboards/rebuild', async (_req, res) => {
  await rebuildLeaderboards();
  await invalidateTags('stats');
  res.json({ ok: true });
});
