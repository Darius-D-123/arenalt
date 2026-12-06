import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { baseOptions } from './common';

/**
 * Komentaras turnyrui arba mačui. Atskira kolekcija (nuoroda), nes komentarų gali būti labai daug
 * ir jie skaitomi puslapiais. Atsakymai saugomi tame pačiame rinkinyje su parent nuoroda.
 */
const commentSchema = new Schema(
  {
    targetType: { type: String, enum: ['tournament', 'match'], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    // Turnyras saugomas visada – pagal jį tikrinamos komentavimo ir moderavimo teisės
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    parent: { type: Schema.Types.ObjectId, ref: 'Comment', default: null },
    text: { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
    repliesCount: { type: Number, default: 0 },
    isDeleted: { type: Boolean, default: false },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  baseOptions,
);

commentSchema.index({ targetType: 1, targetId: 1, parent: 1, createdAt: -1 });
commentSchema.index({ parent: 1, createdAt: 1 });
commentSchema.index({ author: 1, createdAt: -1 });

export type CommentAttrs = InferSchemaType<typeof commentSchema>;
export type CommentDoc = HydratedDocument<CommentAttrs>;
export const Comment = model('Comment', commentSchema);
