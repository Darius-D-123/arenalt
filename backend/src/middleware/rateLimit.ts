import type { NextFunction, Request, Response } from 'express';
import { redis } from '../db/redis';
import { tooMany } from '../lib/errors';

/**
 * Užklausų dažnio ribojimas su Redis (fiksuoto lango skaitliukas):
 * INCR rl:<prefix>:<raktas>; pirmą kartą nustatomas EXPIRE lango trukmei.
 */
export function rateLimit(opts: { prefix: string; limit: number; windowSec: number; by?: 'ip' | 'user' }) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const who = opts.by === 'user' && req.user ? req.user.id : req.ip ?? 'unknown';
    const key = `rl:${opts.prefix}:${who}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, opts.windowSec);
    res.setHeader('X-RateLimit-Limit', opts.limit);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, opts.limit - count));
    if (count > opts.limit) {
      const ttl = await redis.ttl(key);
      res.setHeader('Retry-After', ttl);
      throw tooMany(`Per daug bandymų. Bandykite po ${ttl} s`);
    }
    next();
  };
}
