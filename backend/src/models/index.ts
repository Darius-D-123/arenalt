import { User } from './User';
import { Game } from './Game';
import { Team } from './Team';
import { TeamInvitation } from './TeamInvitation';
import { Tournament } from './Tournament';
import { Registration } from './Registration';
import { Match } from './Match';
import { Comment } from './Comment';
import { Follow } from './Follow';
import { Notification } from './Notification';
import { Announcement } from './Announcement';
import { ModerationLog } from './ModerationLog';
import { logger } from '../lib/logger';

export {
  User,
  Game,
  Team,
  TeamInvitation,
  Tournament,
  Registration,
  Match,
  Comment,
  Follow,
  Notification,
  Announcement,
  ModerationLog,
};

export const allModels = [
  User,
  Game,
  Team,
  TeamInvitation,
  Tournament,
  Registration,
  Match,
  Comment,
  Follow,
  Notification,
  Announcement,
  ModerationLog,
];

/** Sukuria kolekcijas ir suderina indeksus su schemomis (paleidžiama startuojant) */
export async function syncMongoIndexes() {
  for (const m of allModels) {
    await m.createCollection().catch(() => undefined);
    await m.syncIndexes();
  }
  logger.info(`MongoDB indeksai suderinti (${allModels.length} kolekcijos)`);
}
