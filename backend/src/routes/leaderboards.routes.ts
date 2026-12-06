import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../lib/validate';
import { sendCached } from '../lib/cache';
import { getLeaderboard } from '../services/leaderboard.service';
import { overview } from '../services/stats.service';

export const leaderboardsRouter = Router();

leaderboardsRouter.get('/:game', async (req, res) => {
  const q = parse(
    z.object({
      type: z.enum(['teams', 'players']).default('teams'),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
    req.query,
  );
  sendCached(res, await getLeaderboard(String(req.params.game), q.type, q.limit));
});

export const statsRouter = Router();

statsRouter.get('/overview', async (_req, res) => {
  sendCached(res, await overview());
});
