import { createApp } from './app';
import { config } from './config';
import { connectMongo, disconnectMongo } from './db/mongo';
import { connectRedis, disconnectRedis } from './db/redis';
import { connectClickHouse, disconnectClickHouse } from './db/clickhouse';
import { connectElastic } from './db/elastic';
import { logger } from './lib/logger';
import { syncMongoIndexes } from './models';
import { applyJsonSchemaValidators } from './models/validators';
import { registerCacheSubscriber } from './subscribers/cache.subscriber';
import { registerSearchSubscriber } from './subscribers/search.subscriber';
import { ensureIndices, reindexIfEmpty } from './services/search.service';
import { registerAnalyticsSubscriber } from './subscribers/analytics.subscriber';
import { ensureClickHouseSchema, startAnalyticsFlusher, stopAnalyticsFlusher } from './services/analytics.service';

async function main() {
  await connectMongo();
  await syncMongoIndexes();
  await applyJsonSchemaValidators();
  await connectRedis();
  await connectClickHouse();
  await ensureClickHouseSchema();
  await connectElastic();
  await ensureIndices();
  void reindexIfEmpty().catch((err) => logger.error('Perindeksavimas nepavyko', err));

  registerCacheSubscriber();
  registerSearchSubscriber();
  registerAnalyticsSubscriber();
  startAnalyticsFlusher();

  const app = createApp();
  const server = app.listen(config.port, () => {
    logger.info(`ArenaLT API veikia: http://localhost:${config.port}/api`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`${signal}: stabdoma...`);
    server.close();
    await stopAnalyticsFlusher();
    await Promise.allSettled([disconnectMongo(), disconnectRedis(), disconnectClickHouse()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Nepavyko paleisti serverio', err);
  process.exit(1);
});
