import { createApp } from './app';
import { config } from './config';
import { connectMongo, disconnectMongo } from './db/mongo';
import { connectRedis, disconnectRedis } from './db/redis';
import { connectClickHouse, disconnectClickHouse } from './db/clickhouse';
import { connectElastic } from './db/elastic';
import { logger } from './lib/logger';

async function main() {
  await connectMongo();
  await connectRedis();
  await connectClickHouse();
  await connectElastic();

  const app = createApp();
  const server = app.listen(config.port, () => {
    logger.info(`ArenaLT API veikia: http://localhost:${config.port}/api`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`${signal}: stabdoma...`);
    server.close();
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
