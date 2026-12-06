import { Router } from 'express';
import { z } from 'zod';
import { REGIONS } from '../models/common';
import { TOURNAMENT_STATUSES } from '../models/Tournament';
import { pagination, parse } from '../lib/validate';
import { optionalAuth } from '../middleware/auth';
import * as searchService from '../services/search.service';

export const searchRouter = Router();

const searchSchema = pagination.extend({
  q: z.string().max(100).optional(),
  type: z.enum(['all', 'tournaments', 'teams', 'players']).default('all'),
  game: z.string().max(60).optional(),
  status: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(TOURNAMENT_STATUSES)))
    .optional(),
  region: z.enum(REGIONS).optional(),
  recruiting: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

/** FR10: pilno teksto paieška tarp turnyrų, komandų ir žaidėjų */
searchRouter.get('/', optionalAuth, async (req, res) => {
  const p = parse(searchSchema, req.query);
  res.json(await searchService.search(p, req.user?.id));
});

/** Automatinis užbaigimas paieškos laukui */
searchRouter.get('/suggest', async (req, res) => {
  const { q } = parse(z.object({ q: z.string().min(1).max(50) }), req.query);
  res.json(await searchService.suggest(q));
});
