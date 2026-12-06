import { Router } from 'express';
import { z } from 'zod';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser, optionalAuth } from '../middleware/auth';
import * as users from '../services/user.service';

export const usersRouter = Router();

usersRouter.get('/me', authenticate, async (req, res) => {
  res.json(await users.getMe(currentUser(req).id));
});

const updateMeSchema = z
  .object({
    firstName: z.string().min(1).max(50),
    lastName: z.string().min(1).max(50),
    bio: z.string().max(500),
    country: z.string().length(2).transform((s) => s.toUpperCase()),
  })
  .partial();

usersRouter.patch('/me', authenticate, async (req, res) => {
  const body = parse(updateMeSchema, req.body);
  res.json(await users.updateMe(currentUser(req).id, body));
});

const gameAccountsSchema = z.object({
  accounts: z
    .array(
      z.object({
        gameId: objectId,
        nickname: z.string().min(1).max(40),
        rank: z.string().max(40).optional(),
      }),
    )
    .max(20),
});

usersRouter.put('/me/game-accounts', authenticate, async (req, res) => {
  const body = parse(gameAccountsSchema, req.body);
  res.json(await users.setGameAccounts(currentUser(req).id, body.accounts));
});

usersRouter.get('/:username', optionalAuth, async (req, res) => {
  const { username } = parse(z.object({ username: z.string().min(1).max(24) }), req.params);
  res.json(await users.getPublicProfile(username, req.user?.id));
});
