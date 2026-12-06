import { Router } from 'express';
import { z } from 'zod';
import { idParam, parse } from '../lib/validate';
import { authenticate, optionalAuth, viewerOf } from '../middleware/auth';
import * as matches from '../services/match.service';

export const matchesRouter = Router();

const scoreSchema = z.object({
  scoreA: z.number().int().min(0).max(5),
  scoreB: z.number().int().min(0).max(5),
});

matchesRouter.get('/:id', optionalAuth, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await matches.getMatch(id, viewerOf(req)));
});

/** Kapitonas praneša rezultatą */
matchesRouter.post('/:id/report', authenticate, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(scoreSchema, req.body);
  res.json(await matches.reportResult(viewerOf(req), id, body.scoreA, body.scoreB));
});

/** Organizatorius / moderatorius nustato galutinį rezultatą */
matchesRouter.post('/:id/resolve', authenticate, async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(scoreSchema, req.body);
  res.json(await matches.resolveMatch(viewerOf(req), id, body.scoreA, body.scoreB));
});
