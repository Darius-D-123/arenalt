import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { redis } from '../db/redis';
import { User } from '../models';
import { conflict, forbidden, unauthorized } from '../lib/errors';
import { publish } from '../lib/events';
import { signAccessToken } from '../middleware/auth';

/**
 * Sesijos saugomos Redis:
 *   session:<sid>          HASH { userId, refreshHash, ip, userAgent, createdAt }  TTL = refresh galiojimas
 *   user:sessions:<userId> SET  { sid, ... }  – kad užblokavus vartotoją būtų galima ištrinti visas sesijas
 */
const refreshTtlSec = () => config.jwt.refreshTtlDays * 24 * 3600;
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  birthYear: number;
  country?: string;
}

export async function register(input: RegisterInput) {
  const exists = await User.findOne({
    $or: [{ username: input.username.toLowerCase() }, { email: input.email.toLowerCase() }],
  }).lean();
  if (exists) throw conflict('Toks slapyvardis arba el. paštas jau naudojamas');

  const user = await User.create({
    username: input.username,
    email: input.email,
    passwordHash: await bcrypt.hash(input.password, 10),
    firstName: input.firstName,
    lastName: input.lastName,
    birthYear: input.birthYear,
    country: input.country ?? 'LT',
  });
  publish({ type: 'user.registered', actorId: user.id, entityType: 'user', entityId: user.id });
  return user;
}

async function createSession(user: { id: string; username: string; role: 'user' | 'admin' }, meta: { ip?: string; userAgent?: string }) {
  const sid = crypto.randomUUID();
  const secret = crypto.randomBytes(32).toString('hex');
  const key = `session:${sid}`;
  await redis
    .multi()
    .hset(key, {
      userId: user.id,
      refreshHash: sha256(secret),
      ip: meta.ip ?? '',
      userAgent: meta.userAgent ?? '',
      createdAt: new Date().toISOString(),
    })
    .expire(key, refreshTtlSec())
    .sadd(`user:sessions:${user.id}`, sid)
    .exec();
  return {
    accessToken: signAccessToken(user, sid),
    refreshToken: `${sid}.${secret}`,
    expiresIn: config.jwt.accessTtlSec,
  };
}

export async function login(login: string, password: string, meta: { ip?: string; userAgent?: string }) {
  const value = login.toLowerCase().trim();
  const user = await User.findOne({ $or: [{ username: value }, { email: value }] }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw unauthorized('Neteisingas prisijungimo vardas arba slaptažodis');
  }
  if (user.isBlocked) throw forbidden('Paskyra užblokuota');

  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await createSession({ id: user.id, username: user.username, role: user.role as 'user' | 'admin' }, meta);
  publish({ type: 'user.login', actorId: user.id, entityType: 'user', entityId: user.id });
  return { ...tokens, user: user.toJSON() };
}

/** Atnaujinimo rakto rotacija: senas raktas nebegalioja, išduodama nauja pora */
export async function refresh(refreshToken: string) {
  const [sid, secret] = refreshToken.split('.');
  if (!sid || !secret) throw unauthorized('Neteisingas atnaujinimo raktas');
  const key = `session:${sid}`;
  const session = await redis.hgetall(key);
  if (!session.userId || session.refreshHash !== sha256(secret)) {
    throw unauthorized('Atnaujinimo raktas negalioja');
  }
  const user = await User.findById(session.userId).lean();
  if (!user || user.isBlocked) {
    await redis.del(key);
    throw unauthorized('Vartotojas nerastas arba užblokuotas');
  }
  const newSecret = crypto.randomBytes(32).toString('hex');
  await redis.multi().hset(key, 'refreshHash', sha256(newSecret)).expire(key, refreshTtlSec()).exec();
  const authUser = { id: String(user._id), username: user.username, role: user.role as 'user' | 'admin' };
  return {
    accessToken: signAccessToken(authUser, sid),
    refreshToken: `${sid}.${newSecret}`,
    expiresIn: config.jwt.accessTtlSec,
  };
}

export async function logout(userId: string, sid: string) {
  await redis.multi().del(`session:${sid}`).srem(`user:sessions:${userId}`, sid).exec();
  publish({ type: 'user.logout', actorId: userId, entityType: 'user', entityId: userId });
}

/** Ištrina visas vartotojo sesijas (pvz. jį užblokavus) */
export async function revokeAllSessions(userId: string) {
  const setKey = `user:sessions:${userId}`;
  const sids = await redis.smembers(setKey);
  if (sids.length) await redis.del(...sids.map((s) => `session:${s}`));
  await redis.del(setKey);
  return sids.length;
}
