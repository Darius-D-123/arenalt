import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions } from './common';

const gameSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    genre: { type: String, required: true, trim: true, maxlength: 40 },
    // Kiek žaidėjų žaidžia vienoje komandoje (pvz. CS2 – 5, EA FC – 1)
    teamSize: { type: Number, required: true, min: 1, max: 10 },
    maxSubstitutes: { type: Number, default: 2, min: 0, max: 5 },
    platforms: { type: [String], default: ['PC'] },
    description: { type: String, maxlength: 1000, default: '' },
    isActive: { type: Boolean, default: true },
  },
  baseOptions,
);

export type GameAttrs = InferSchemaType<typeof gameSchema>;
export type GameDoc = HydratedDocument<GameAttrs>;
export const Game = model('Game', gameSchema);
