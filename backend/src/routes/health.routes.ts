import { Router } from 'express';
import { pingMongo } from '../db/mongo';
import { pingRedis } from '../db/redis';
import { pingClickHouse } from '../db/clickhouse';
import { pingElastic } from '../db/elastic';

export const healthRouter = Router();

/** Sistemos būsena: ar pasiekiamos visos keturios duomenų bazės */
healthRouter.get('/', async (_req, res) => {
  const [mongo, redis, clickhouse, elasticsearch] = await Promise.all([
    pingMongo(),
    pingRedis(),
    pingClickHouse(),
    pingElastic(),
  ]);
  const ok = mongo && redis && clickhouse && elasticsearch;
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    services: { mongo, redis, clickhouse, elasticsearch },
    time: new Date().toISOString(),
  });
});
