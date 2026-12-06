import { Schema, model, type InferSchemaType } from 'mongoose';

export const NOTIFICATION_TYPES = [
  'team_invite',
  'join_request',
  'invitation_accepted',
  'invitation_declined',
  'removed_from_team',
  'registration_pending',
  'registration_approved',
  'registration_rejected',
  'tournament_started',
  'tournament_completed',
  'tournament_cancelled',
  'match_ready',
  'match_result',
  'match_disputed',
  'announcement',
  'moderator_added',
] as const;

const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 150 },
    body: { type: String, maxlength: 500, default: '' },
    link: { type: String, default: '' },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });
// TTL indeksas: pranešimai automatiškai ištrinami po 90 dienų
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

export type NotificationAttrs = InferSchemaType<typeof notificationSchema>;
export const Notification = model('Notification', notificationSchema);
