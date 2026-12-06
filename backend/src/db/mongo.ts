import mongoose from 'mongoose';
import { config } from '../config';
import { logger } from '../lib/logger';

export async function connectMongo() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.mongo.uri, { serverSelectionTimeoutMS: 30_000 });
  logger.info(`MongoDB prisijungta: ${mongoose.connection.name}`);
}

export async function pingMongo(): Promise<boolean> {
  try {
    const res = await mongoose.connection.db?.admin().ping();
    return res?.ok === 1;
  } catch {
    return false;
  }
}

export async function disconnectMongo() {
  await mongoose.disconnect();
}
