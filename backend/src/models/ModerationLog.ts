import { Schema, model, type InferSchemaType } from 'mongoose';

export const MODERATION_ACTIONS = [
  'status_change',
  'approve_registration',
  'reject_registration',
  'remove_registration',
  'generate_bracket',
  'resolve_match',
  'delete_comment',
  'add_moderator',
  'remove_moderator',
  'post_announcement',
  'delete_announcement',
] as const;

/** Moderavimo veiksmų žurnalas – kas, kada ir ką pakeitė turnyre (audit log) */
const moderationLogSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, enum: MODERATION_ACTIONS, required: true },
    targetType: { type: String, default: '' },
    targetId: { type: Schema.Types.ObjectId },
    details: { type: String, maxlength: 500, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

moderationLogSchema.index({ tournament: 1, createdAt: -1 });

export type ModerationLogAttrs = InferSchemaType<typeof moderationLogSchema>;
export const ModerationLog = model('ModerationLog', moderationLogSchema);
