import crypto from 'node:crypto';
import { redis } from '../db/redis';
import { conflict } from './errors';

// Lua skriptas: ištrina raktą tik jei jo reikšmė sutampa (kad nepaleistume svetimo užrakto)
const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end`;

/**
 * Paskirstytas užraktas su Redis: SET lock:<key> <token> NX PX <ttl>.
 * Naudojamas ten, kur lygiagrečios užklausos gali sukelti lenktynių sąlygas
 * (pvz. dvi komandos registruojasi į paskutinę vietą, du kapitonai vienu metu praneša rezultatą).
 */
export async function withLock<T>(key: string, fn: () => Promise<T>, opts: { ttlMs?: number; waitMs?: number } = {}): Promise<T> {
  const ttlMs = opts.ttlMs ?? 10_000;
  const waitMs = opts.waitMs ?? 5_000;
  const lockKey = `lock:${key}`;
  const token = crypto.randomUUID();
  const deadline = Date.now() + waitMs;

  let delay = 25;
  for (;;) {
    const ok = await redis.set(lockKey, token, 'PX', ttlMs, 'NX');
    if (ok === 'OK') break;
    if (Date.now() > deadline) throw conflict('Resursas užimtas, bandykite dar kartą');
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 2, 250);
  }

  try {
    return await fn();
  } finally {
    await redis.eval(RELEASE_SCRIPT, 1, lockKey, token);
  }
}
