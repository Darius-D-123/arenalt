import mongoose from 'mongoose';
import { logger } from '../lib/logger';

/**
 * MongoDB lygio $jsonSchema validacija svarbiausioms kolekcijoms.
 * Mongoose tikrina duomenis programoje, o šios taisyklės saugo DB net jei
 * duomenys įrašomi kitu keliu (pvz. per mongosh ar kitą servisą).
 */
const validators: Record<string, object> = {
  users: {
    bsonType: 'object',
    required: ['username', 'email', 'passwordHash', 'firstName', 'lastName', 'birthYear', 'role'],
    properties: {
      username: { bsonType: 'string', pattern: '^[a-z0-9_]{3,24}$' },
      email: { bsonType: 'string', pattern: '^.+@.+\\..+$' },
      birthYear: { bsonType: ['int', 'long', 'double'], minimum: 1900 },
      role: { enum: ['user', 'admin'] },
      gameAccounts: {
        bsonType: 'array',
        items: { bsonType: 'object', required: ['game', 'nickname'] },
      },
    },
  },
  teams: {
    bsonType: 'object',
    required: ['name', 'tag', 'slug', 'game', 'captain', 'members'],
    properties: {
      tag: { bsonType: 'string', pattern: '^[A-Z0-9]{2,5}$' },
      members: {
        bsonType: 'array',
        minItems: 1,
        maxItems: 15,
        items: {
          bsonType: 'object',
          required: ['user', 'role'],
          properties: { role: { enum: ['captain', 'player', 'substitute', 'coach'] } },
        },
      },
    },
  },
  tournaments: {
    bsonType: 'object',
    required: ['name', 'slug', 'game', 'organizer', 'status', 'maxTeams', 'startsAt'],
    properties: {
      status: {
        enum: ['draft', 'registration_open', 'registration_closed', 'in_progress', 'completed', 'cancelled'],
      },
      visibility: { enum: ['public', 'private'] },
      maxTeams: { bsonType: ['int', 'long', 'double'], minimum: 2, maximum: 64 },
      commentPolicy: { enum: ['everyone', 'participants', 'nobody'] },
    },
  },
  registrations: {
    bsonType: 'object',
    required: ['tournament', 'team', 'registeredBy', 'status'],
    properties: { status: { enum: ['pending', 'approved', 'rejected', 'withdrawn'] } },
  },
  matches: {
    bsonType: 'object',
    required: ['tournament', 'round', 'position', 'status'],
    properties: {
      status: { enum: ['pending', 'ready', 'disputed', 'completed'] },
      scoreA: { bsonType: ['int', 'long', 'double'], minimum: 0 },
      scoreB: { bsonType: ['int', 'long', 'double'], minimum: 0 },
    },
  },
  comments: {
    bsonType: 'object',
    required: ['targetType', 'targetId', 'tournament', 'author', 'text'],
    properties: {
      targetType: { enum: ['tournament', 'match'] },
      text: { bsonType: 'string', minLength: 1, maxLength: 1000 },
    },
  },
};

export async function applyJsonSchemaValidators() {
  const db = mongoose.connection.db;
  if (!db) return;
  for (const [collection, schema] of Object.entries(validators)) {
    await db.command({
      collMod: collection,
      validator: { $jsonSchema: schema },
      validationLevel: 'moderate',
      validationAction: 'error',
    });
  }
  logger.info(`MongoDB $jsonSchema validacija pritaikyta (${Object.keys(validators).length} kolekcijos)`);
}
