import { Router } from 'express';
import { z } from 'zod';
import { objectId, parse } from '../lib/validate';
import { sendCached } from '../lib/cache';
import { authenticate, requireAdmin } from '../middleware/auth';
import * as reports from '../services/report.service';

/** FR12 raportai (administratoriui) */
export const reportsRouter = Router();

reportsRouter.use(authenticate, requireAdmin);

const rangeSchema = z.object({
  period: z.enum(['day', 'week', 'month']).default('day'),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const rangeOf = (req: { query: unknown }) => {
  const q = parse(rangeSchema, req.query);
  return { period: q.period, range: reports.defaultRange(q.period, q.from, q.to) };
};

reportsRouter.get('/overview', async (_req, res) => {
  sendCached(res, await reports.analyticsOverview());
});

reportsRouter.get('/users/registrations', async (req, res) => {
  const { period, range } = rangeOf(req);
  sendCached(res, await reports.newUsers(period, range));
});

reportsRouter.get('/tournaments/activity', async (req, res) => {
  const { period, range } = rangeOf(req);
  const { gameId } = parse(z.object({ gameId: objectId.optional() }), req.query);
  sendCached(res, await reports.tournamentActivity(period, range, gameId));
});

reportsRouter.get('/tournaments/top', async (req, res) => {
  const { range } = rangeOf(req);
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) }), req.query);
  sendCached(res, await reports.topTournaments(range, limit));
});

reportsRouter.get('/engagement/averages', async (_req, res) => {
  sendCached(res, await reports.engagementAverages());
});

reportsRouter.get('/users/activity', async (req, res) => {
  const { range } = rangeOf(req);
  const { groupBy } = parse(z.object({ groupBy: z.enum(['age', 'segment']).default('age') }), req.query);
  sendCached(res, await reports.userActivity(range, groupBy));
});

reportsRouter.get('/search/top-queries', async (req, res) => {
  const { range } = rangeOf(req);
  const { limit } = parse(z.object({ limit: z.coerce.number().int().min(1).max(50).default(15) }), req.query);
  sendCached(res, await reports.topSearches(range, limit));
});

reportsRouter.get('/matches/views-heatmap', async (req, res) => {
  const { range } = rangeOf(req);
  sendCached(res, await reports.matchViewsHeatmap(range));
});
