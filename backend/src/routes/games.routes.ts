import { Router } from 'express';
import { z } from 'zod';
import { idParam, parse } from '../lib/validate';
import { authenticate, requireAdmin } from '../middleware/auth';
import * as games from '../services/game.service';

export const gamesRouter = Router();

gamesRouter.get('/', async (_req, res) => {
  res.json(await games.listGames());
});

gamesRouter.get('/:slug', async (req, res) => {
  res.json(await games.getGame(String(req.params.slug)));
});

const gameSchema = z.object({
  name: z.string().min(1).max(60),
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  genre: z.string().min(1).max(40),
  teamSize: z.number().int().min(1).max(10),
  maxSubstitutes: z.number().int().min(0).max(5).optional(),
  platforms: z.array(z.string().max(20)).max(10).optional(),
  description: z.string().max(1000).optional(),
  isActive: z.boolean().optional(),
});

gamesRouter.post('/', authenticate, requireAdmin, async (req, res) => {
  res.status(201).json(await games.createGame(parse(gameSchema, req.body)));
});

gamesRouter.patch('/:id', authenticate, requireAdmin, async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await games.updateGame(id, parse(gameSchema.partial(), req.body)));
});
