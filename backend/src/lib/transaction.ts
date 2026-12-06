import mongoose, { type ClientSession } from 'mongoose';

/**
 * Vykdo funkciją MongoDB transakcijoje (reikalingas replica set).
 * Jei funkcija meta klaidą – visi pakeitimai atšaukiami.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result as T;
  } finally {
    await session.endSession();
  }
}
