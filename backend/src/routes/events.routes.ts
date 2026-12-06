import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../lib/validate';
import { publish } from '../lib/events';
import { authenticate, currentUser, optionalAuth } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';

/**
 * Kliento siunčiami analitikos įvykiai.
 * Heartbeat siunčiamas kas 60 s, kol naršyklės skirtukas aktyvus – taip skaičiuojamas laikas platformoje.
 */
export const eventsRouter = Router();

eventsRouter.post(
  '/heartbeat',
  authenticate,
  rateLimit({ prefix: 'heartbeat', limit: 3, windowSec: 50, by: 'user' }),
  async (req, res) => {
    const user = currentUser(req);
    publish({ type: 'user.heartbeat', actorId: user.id, entityType: 'user', entityId: user.id, data: { durationSec: 60 } });
    res.status(204).end();
  },
);

eventsRouter.post('/page-view', optionalAuth, async (req, res) => {
  const { path } = parse(z.object({ path: z.string().min(1).max(200) }), req.body);
  publish({ type: 'page.viewed', actorId: req.user?.id, entityType: 'page', data: { path } });
  res.status(204).end();
});
