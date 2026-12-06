import { Client } from '@elastic/elasticsearch';
import { config } from '../config';
import { logger } from '../lib/logger';

export const elastic = new Client({ node: config.elastic.url, requestTimeout: 10_000 });

/** Indekso pavadinimas su prefiksu, pvz. arenalt_tournaments */
export const indexName = (name: string) => `${config.elastic.indexPrefix}_${name}`;

export async function connectElastic() {
  // Elasticsearch gali pasileisti lėčiau nei backend – bandome kelis kartus
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      await elastic.ping();
      logger.info('Elasticsearch prisijungta');
      return;
    } catch {
      logger.warn(`Laukiama Elasticsearch (${attempt}/30)...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Nepavyko prisijungti prie Elasticsearch');
}

export async function pingElastic(): Promise<boolean> {
  try {
    return await elastic.ping();
  } catch {
    return false;
  }
}
