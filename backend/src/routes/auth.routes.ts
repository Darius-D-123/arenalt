import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import * as auth from '../services/auth.service';

export const authRouter = Router();

const currentYear = new Date().getFullYear();

const registerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(24)
    .regex(/^[a-zA-Z0-9_]+$/, 'Tik raidės, skaičiai ir _'),
  email: z.string().email('Neteisingas el. paštas'),
  password: z.string().min(8, 'Slaptažodis turi būti bent 8 simbolių').max(100),
  firstName: z.string().min(1).max(50),
  lastName: z.string().min(1).max(50),
  birthYear: z.number().int().min(1900).max(currentYear - 13, 'Registruotis gali nuo 13 metų'),
  country: z.string().length(2).optional(),
});

authRouter.post('/register', rateLimit({ prefix: 'register', limit: 20, windowSec: 3600 }), async (req, res) => {
  const body = parse(registerSchema, req.body);
  const user = await auth.register(body);
  const tokens = await auth.login(body.username, body.password, { ip: req.ip, userAgent: req.get('user-agent') });
  res.status(201).json({ ...tokens, user: user.toJSON() });
});

const loginSchema = z.object({
  login: z.string().min(1, 'Įveskite slapyvardį arba el. paštą'),
  password: z.string().min(1),
});

// Prisijungimo bandymų ribojimas: 10 bandymų per 15 min. iš vieno IP
authRouter.post('/login', rateLimit({ prefix: 'login', limit: 10, windowSec: 900 }), async (req, res) => {
  const body = parse(loginSchema, req.body);
  res.json(await auth.login(body.login, body.password, { ip: req.ip, userAgent: req.get('user-agent') }));
});

authRouter.post('/refresh', async (req, res) => {
  const body = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  res.json(await auth.refresh(body.refreshToken));
});

authRouter.post('/logout', authenticate, async (req, res) => {
  const user = currentUser(req);
  await auth.logout(user.id, user.sid);
  res.status(204).end();
});
