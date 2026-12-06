import Redis from 'ioredis';
import { config } from '../config';
import { logger } from '../lib/logger';

export const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  maxRetriesPerRequest: 3,
});

redis.on('error', (err) => logger.error('Redis klaida', err.message));

export async function connectRedis() {
  await redis.connect();
  logger.info('Redis prisijungta');
}

export async function pingRedis(): Promise<boolean> {
  try {
    return (await redis.ping()) === 'PONG';
  } catch {
    return false;
  }
}

export async function disconnectRedis() {
  await redis.quit();
}
