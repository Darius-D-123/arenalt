import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions } from './common';

/** Žaidimo paskyra – įterpta (embedded), nes visada rodoma kartu su profiliu ir jų nedaug */
const gameAccountSchema = new Schema(
  {
    game: { type: Schema.Types.ObjectId, ref: 'Game', required: true },
    nickname: { type: String, required: true, trim: true, maxlength: 40 },
    rank: { type: String, trim: true, maxlength: 40, default: '' },
  },
  { _id: false },
);

const statsSchema = new Schema(
  {
    matchesPlayed: { type: Number, default: 0 },
    matchesWon: { type: Number, default: 0 },
    tournamentsPlayed: { type: Number, default: 0 },
    tournamentsWon: { type: Number, default: 0 },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 24,
      match: /^[a-z0-9_]+$/,
    },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    passwordHash: { type: String, required: true, select: false },
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    birthYear: { type: Number, required: true, min: 1900, max: new Date().getFullYear() },
    country: { type: String, default: 'LT', uppercase: true, minlength: 2, maxlength: 2 },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    bio: { type: String, maxlength: 500, default: '' },
    gameAccounts: { type: [gameAccountSchema], default: [] },
    // Denormalizuota statistika – atnaujinama pasibaigus mačui / turnyrui
    stats: { type: statsSchema, default: () => ({}) },
    isBlocked: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
  },
  {
    ...baseOptions,
    // Slaptažodžio maiša niekada negrąžinama per API
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc: unknown, ret: Record<string, unknown>) => {
        delete ret.passwordHash;
        return ret;
      },
    },
  },
);

userSchema.index({ 'gameAccounts.game': 1 });
userSchema.index({ createdAt: -1 });

export type UserAttrs = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserAttrs>;
export const User = model('User', userSchema);
