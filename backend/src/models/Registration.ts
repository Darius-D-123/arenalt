import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions } from './common';

/**
 * Komandos sudėtis registracijos momentu (snapshot) – įterpta, nes ji neturi keistis,
 * net jei vėliau komandos nariai pasikeis.
 */
const rosterEntrySchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    username: { type: String, required: true },
    role: { type: String, required: true },
  },
  { _id: false },
);

const registrationSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true },
    team: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
    registeredBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    roster: { type: [rosterEntrySchema], default: [] },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn'], default: 'approved' },
    seed: { type: Number },
    placement: { type: Number },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
  },
  baseOptions,
);

// Komanda į tą patį turnyrą gali būti užregistruota tik vieną kartą
registrationSchema.index({ tournament: 1, team: 1 }, { unique: true });
registrationSchema.index({ tournament: 1, status: 1 });
registrationSchema.index({ 'roster.user': 1 });
registrationSchema.index({ team: 1, createdAt: -1 });

export type RegistrationAttrs = InferSchemaType<typeof registrationSchema>;
export type RegistrationDoc = HydratedDocument<RegistrationAttrs>;
export const Registration = model('Registration', registrationSchema);
