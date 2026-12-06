import dotenv from 'dotenv';

// Vietinei plėtrai skaitome backend/.env arba šakninį .env (Docker aplinkoje kintamuosius paduoda compose)
dotenv.config({ path: ['.env', '../.env'], quiet: true });

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? fallback : Number(raw);
  if (Number.isNaN(value)) throw new Error(`Aplinkos kintamasis ${name} turi būti skaičius`);
  return value;
}

export const config = {
  port: num('PORT', 4000),
  env: process.env.NODE_ENV ?? 'development',
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173,http://localhost:8080').split(','),
  jwt: {
    secret: process.env.JWT_SECRET ?? 'arenalt-dev-secret',
    accessTtlSec: num('JWT_ACCESS_TTL', 3600),
    refreshTtlDays: num('REFRESH_TTL_DAYS', 7),
  },
  mongo: {
    uri: process.env.MONGO_URI ?? 'mongodb://localhost:27017/arenalt?directConnection=true',
  },
  redis: {
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
  },
  clickhouse: {
    url: process.env.CLICKHOUSE_URL ?? 'http://localhost:8123',
    user: process.env.CLICKHOUSE_USER ?? 'default',
    password: process.env.CLICKHOUSE_PASSWORD ?? '',
    database: process.env.CLICKHOUSE_DB ?? 'arenalt',
  },
  elastic: {
    url: process.env.ELASTIC_URL ?? 'http://localhost:9200',
    indexPrefix: process.env.ELASTIC_INDEX_PREFIX ?? 'arenalt',
  },
};

export const isProd = config.env === 'production';
