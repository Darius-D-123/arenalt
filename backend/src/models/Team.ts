import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions, REGIONS } from './common';

export const MEMBER_ROLES = ['captain', 'player', 'substitute', 'coach'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** Komandos narys – įterptas, nes narių nedaug (≤ 10) ir jie visada skaitomi kartu su komanda */
const memberSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: MEMBER_ROLES, required: true },
    joinedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const teamSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 3, maxlength: 40 },
    tag: { type: String, required: true, trim: true, uppercase: true, minlength: 2, maxlength: 5, match: /^[A-Z0-9]+$/ },
    slug: { type: String, required: true, unique: true },
    game: { type: Schema.Types.ObjectId, ref: 'Game', required: true },
    captain: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    members: { type: [memberSchema], default: [] },
    description: { type: String, maxlength: 1000, default: '' },
    region: { type: String, enum: REGIONS, default: 'LT' },
    isRecruiting: { type: Boolean, default: true },
    stats: {
      matchesPlayed: { type: Number, default: 0 },
      matchesWon: { type: Number, default: 0 },
      tournamentsPlayed: { type: Number, default: 0 },
      tournamentsWon: { type: Number, default: 0 },
    },
  },
  baseOptions,
);

// Komandos pavadinimas unikalus žaidimo ribose
teamSchema.index({ game: 1, name: 1 }, { unique: true, collation: { locale: 'lt', strength: 2 } });
// Verslo taisyklė DB lygiu: vartotojas viename žaidime gali būti tik vienos komandos narys
// (unikalus multikey indeksas tikrina unikalumą tarp skirtingų dokumentų)
teamSchema.index({ game: 1, 'members.user': 1 }, { unique: true });
teamSchema.index({ captain: 1 });

export type TeamAttrs = InferSchemaType<typeof teamSchema>;
export type TeamDoc = HydratedDocument<TeamAttrs>;
export const Team = model('Team', teamSchema);
