import crypto from 'node:crypto';
import type { Response } from 'express';
import { redis } from '../db/redis';
import { logger } from './logger';

/**
 * Spartinančioji atmintis (cache) Redis'e su žymomis (tags).
 *   cache:<raktas>        – JSON reikšmė su TTL
 *   cachetag:<žyma>       – SET su cache raktais, susietais su ta žyma
 * Pasikeitus duomenims, prenumeratorius išvalo žymą – ištrinami visi su ja susiję raktai.
 */
export interface CacheResult<T> {
  value: T;
  hit: boolean;
}

export async function cached<T>(
  key: string,
  ttlSec: number,
  tags: string[],
  producer: () => Promise<T>,
): Promise<CacheResult<T>> {
  const fullKey = `cache:${key}`;
  try {
    const raw = await redis.get(fullKey);
    if (raw !== null) return { value: JSON.parse(raw) as T, hit: true };
  } catch (err) {
    logger.warn('Cache skaitymo klaida – skaičiuojama iš naujo', (err as Error).message);
  }

  const value = await producer();
  try {
    const multi = redis.multi().set(fullKey, JSON.stringify(value), 'EX', ttlSec);
    for (const tag of tags) {
      multi.sadd(`cachetag:${tag}`, fullKey).expire(`cachetag:${tag}`, Math.max(ttlSec, 3600));
    }
    await multi.exec();
  } catch (err) {
    logger.warn('Cache rašymo klaida', (err as Error).message);
  }
  return { value, hit: false };
}

export async function invalidateTags(...tags: string[]) {
  let removed = 0;
  for (const tag of tags) {
    const setKey = `cachetag:${tag}`;
    const keys = await redis.smembers(setKey);
    if (keys.length) removed += await redis.del(...keys);
    await redis.del(setKey);
  }
  if (removed) logger.debug(`Cache išvalyta: ${tags.join(', ')} (${removed} raktai)`);
  return removed;
}

/** Stabilus raktas iš užklausos parametrų */
export function hashKey(obj: unknown) {
  return crypto.createHash('md5').update(JSON.stringify(obj)).digest('hex').slice(0, 16);
}

/** Atsakymas su X-Cache antrašte (HIT – iš Redis, MISS – suskaičiuota dabar) */
export function sendCached<T>(res: Response, result: CacheResult<T>) {
  res.setHeader('X-Cache', result.hit ? 'HIT' : 'MISS');
  res.json(result.value);
}
