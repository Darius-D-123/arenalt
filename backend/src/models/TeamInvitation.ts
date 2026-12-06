import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions } from './common';

/**
 * Kvietimas (kapitonas → vartotojas) arba prašymas prisijungti (vartotojas → komanda).
 * Atskira kolekcija (nuoroda), nes kvietimai turi savo gyvavimo ciklą ir istoriją.
 */
const invitationSchema = new Schema(
  {
    team: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['invite', 'request'], required: true },
    status: { type: String, enum: ['pending', 'accepted', 'declined', 'cancelled'], default: 'pending' },
    message: { type: String, maxlength: 300, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    respondedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    respondedAt: { type: Date },
  },
  baseOptions,
);

// Tarp tos pačios komandos ir vartotojo gali būti tik vienas laukiantis kvietimas / prašymas
invitationSchema.index(
  { team: 1, user: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' }, name: 'one_pending_per_team_user' },
);
invitationSchema.index({ user: 1, status: 1, createdAt: -1 });
invitationSchema.index({ team: 1, status: 1, createdAt: -1 });

export type InvitationAttrs = InferSchemaType<typeof invitationSchema>;
export type InvitationDoc = HydratedDocument<InvitationAttrs>;
export const TeamInvitation = model('TeamInvitation', invitationSchema);
