import { createClient, type ClickHouseClient } from '@clickhouse/client';
import { config } from '../config';
import { logger } from '../lib/logger';

export let clickhouse: ClickHouseClient;

export async function connectClickHouse() {
  // Pirmiausia sukuriame duomenų bazę (jei jos nėra), tada jungiamės prie jos
  const admin = createClient({
    url: config.clickhouse.url,
    username: config.clickhouse.user,
    password: config.clickhouse.password,
  });
  await admin.command({ query: `CREATE DATABASE IF NOT EXISTS ${config.clickhouse.database}` });
  await admin.close();

  clickhouse = createClient({
    url: config.clickhouse.url,
    username: config.clickhouse.user,
    password: config.clickhouse.password,
    database: config.clickhouse.database,
  });
  logger.info(`ClickHouse prisijungta: ${config.clickhouse.database}`);
}

export async function pingClickHouse(): Promise<boolean> {
  try {
    const res = await clickhouse.ping();
    return res.success;
  } catch {
    return false;
  }
}

export async function disconnectClickHouse() {
  await clickhouse?.close();
}
