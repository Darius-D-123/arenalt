/**
 * Pilnas Elasticsearch perindeksavimas iš MongoDB.
 * Paleidimas: npm run reindex   (Docker: docker compose exec backend npm run reindex)
 */
import { connectMongo, disconnectMongo } from '../db/mongo';
import { connectElastic } from '../db/elastic';
import { reindexAll } from '../services/search.service';
import { logger } from '../lib/logger';

async function main() {
  await connectMongo();
  await connectElastic();
  const counts = await reindexAll();
  logger.info(`Baigta: ${JSON.stringify(counts)}`);
  await disconnectMongo();
}

main().catch((err) => {
  logger.error('Perindeksavimas nepavyko', err);
  process.exit(1);
});
