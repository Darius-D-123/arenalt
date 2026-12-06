import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions } from './common';

/** Kapitono pranešimas apie rezultatą – įterptas, nes mače jų būna daugiausia 2 */
const reportSchema = new Schema(
  {
    team: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
    scoreA: { type: Number, required: true, min: 0 },
    scoreB: { type: Number, required: true, min: 0 },
    reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reportedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

export const MATCH_STATUSES = ['pending', 'ready', 'disputed', 'completed'] as const;

const matchSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true },
    round: { type: Number, required: true, min: 1 },
    position: { type: Number, required: true, min: 0 },
    label: { type: String, default: '' },
    teamA: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    teamB: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    scoreA: { type: Number, default: 0 },
    scoreB: { type: Number, default: 0 },
    winner: { type: Schema.Types.ObjectId, ref: 'Team', default: null },
    // pending – laukiama komandų, ready – galima žaisti, disputed – ginčas, completed – baigtas
    status: { type: String, enum: MATCH_STATUSES, default: 'pending' },
    isBye: { type: Boolean, default: false },
    bestOf: { type: Number, enum: [1, 3, 5], default: 1 },
    scheduledAt: { type: Date },
    // Nuoroda į kitą tinklelio mačą, į kurį pereina laimėtojas
    nextMatch: { type: Schema.Types.ObjectId, ref: 'Match', default: null },
    nextSlot: { type: String, enum: ['A', 'B', null], default: null },
    reports: { type: [reportSchema], default: [] },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    completedAt: { type: Date },
    counters: {
      views: { type: Number, default: 0 },
      comments: { type: Number, default: 0 },
    },
  },
  baseOptions,
);

matchSchema.index({ tournament: 1, round: 1, position: 1 }, { unique: true });
matchSchema.index({ tournament: 1, status: 1 });
matchSchema.index({ teamA: 1, completedAt: -1 });
matchSchema.index({ teamB: 1, completedAt: -1 });

export type MatchAttrs = InferSchemaType<typeof matchSchema>;
export type MatchDoc = HydratedDocument<MatchAttrs>;
export const Match = model('Match', matchSchema);
