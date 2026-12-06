import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions, REGIONS } from './common';

export const TOURNAMENT_STATUSES = [
  'draft',
  'registration_open',
  'registration_closed',
  'in_progress',
  'completed',
  'cancelled',
] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

const prizeSchema = new Schema(
  {
    place: { type: Number, required: true, min: 1 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'EUR' },
  },
  { _id: false },
);

const standingSchema = new Schema(
  {
    team: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
    place: { type: Number, required: true },
  },
  { _id: false },
);

const tournamentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 3, maxlength: 80 },
    slug: { type: String, required: true, unique: true },
    game: { type: Schema.Types.ObjectId, ref: 'Game', required: true },
    organizer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    moderators: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
    description: { type: String, maxlength: 5000, default: '' },
    rules: { type: String, maxlength: 10000, default: '' },
    region: { type: String, enum: REGIONS, default: 'LT' },
    format: { type: String, enum: ['single_elimination'], default: 'single_elimination' },
    bestOf: { type: Number, enum: [1, 3, 5], default: 1 },
    finalBestOf: { type: Number, enum: [1, 3, 5], default: 3 },
    maxTeams: { type: Number, required: true, min: 2, max: 64, default: 16 },
    visibility: { type: String, enum: ['public', 'private'], default: 'public' },
    // Privačiam turnyrui registruotis reikia kvietimo kodo
    inviteCode: { type: String },
    requiresApproval: { type: Boolean, default: false },
    commentPolicy: { type: String, enum: ['everyone', 'participants', 'nobody'], default: 'everyone' },
    status: { type: String, enum: TOURNAMENT_STATUSES, default: 'draft' },
    registrationClosesAt: { type: Date },
    startsAt: { type: Date, required: true },
    location: {
      type: { type: String, enum: ['online', 'lan'], default: 'online' },
      venue: { type: String, default: '' },
      city: { type: String, default: '' },
    },
    prizes: { type: [prizeSchema], default: [] },
    tags: { type: [String], default: [] },
    // Denormalizuoti skaitliukai greitam atvaizdavimui sąrašuose
    counters: {
      registeredTeams: { type: Number, default: 0 },
      followers: { type: Number, default: 0 },
      comments: { type: Number, default: 0 },
      views: { type: Number, default: 0 },
    },
    winner: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    standings: { type: [standingSchema], default: [] },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  baseOptions,
);

tournamentSchema.virtual('prizePoolTotal').get(function (this: { prizes?: { amount?: number }[] }) {
  return (this.prizes ?? []).reduce((sum: number, p) => sum + (p.amount ?? 0), 0);
});

tournamentSchema.index({ status: 1, startsAt: 1 });
tournamentSchema.index({ game: 1, status: 1, startsAt: -1 });
tournamentSchema.index({ organizer: 1, createdAt: -1 });
tournamentSchema.index({ moderators: 1 });

export type TournamentAttrs = InferSchemaType<typeof tournamentSchema>;
export type TournamentDoc = HydratedDocument<TournamentAttrs>;
export const Tournament = model('Tournament', tournamentSchema);
