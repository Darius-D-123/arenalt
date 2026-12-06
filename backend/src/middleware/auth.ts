import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { redis } from '../db/redis';
import { forbidden, unauthorized } from '../lib/errors';

export interface AuthUser {
  id: string;
  username: string;
  role: 'user' | 'admin';
  sid: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface AccessPayload {
  sub: string;
  username: string;
  role: 'user' | 'admin';
  sid: string;
}

export function signAccessToken(user: Omit<AuthUser, 'sid'>, sid: string) {
  const payload: AccessPayload = { sub: user.id, username: user.username, role: user.role, sid };
  return jwt.sign(payload, config.jwt.secret, { expiresIn: config.jwt.accessTtlSec });
}

async function readUser(req: Request): Promise<AuthUser | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  let payload: AccessPayload;
  try {
    payload = jwt.verify(header.slice(7), config.jwt.secret) as AccessPayload;
  } catch {
    throw unauthorized('Prieigos raktas negalioja arba baigė galioti');
  }
  // Sesija turi egzistuoti Redis – atsijungus ar užblokavus vartotoją raktas iškart nebegalioja
  const alive = await redis.exists(`session:${payload.sid}`);
  if (!alive) throw unauthorized('Sesija baigėsi, prisijunkite iš naujo');
  return { id: payload.sub, username: payload.username, role: payload.role, sid: payload.sid };
}

/** Privalomas prisijungimas */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const user = await readUser(req);
  if (!user) throw unauthorized();
  req.user = user;
  next();
}

/** Neprivalomas prisijungimas: jei raktas pateiktas – vartotojas nustatomas */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  req.user = (await readUser(req)) ?? undefined;
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') throw forbidden('Reikalingos administratoriaus teisės');
  next();
}

/** Patogumui maršrutuose: grąžina prisijungusį vartotoją arba meta 401 */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

/** Teisių tikrinimui naudojamas „žiūrovas“ (gali būti ir neprisijungęs svečias) */
export function viewerOf(req: Request): { id?: string; role?: 'user' | 'admin' } {
  return { id: req.user?.id, role: req.user?.role };
}
