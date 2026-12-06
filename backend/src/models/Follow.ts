import { Schema, model, type InferSchemaType } from 'mongoose';

export const FOLLOW_TARGETS = ['tournament', 'team', 'game'] as const;
export type FollowTarget = (typeof FOLLOW_TARGETS)[number];

const followSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: FOLLOW_TARGETS, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// Tą patį objektą galima sekti tik vieną kartą
followSchema.index({ user: 1, targetType: 1, targetId: 1 }, { unique: true });
followSchema.index({ targetType: 1, targetId: 1 });

export type FollowAttrs = InferSchemaType<typeof followSchema>;
export const Follow = model('Follow', followSchema);
