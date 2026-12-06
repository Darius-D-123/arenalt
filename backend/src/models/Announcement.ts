import { Schema, model, type InferSchemaType } from 'mongoose';
import { baseOptions } from './common';

/** Turnyro skelbimas (naujiena), kurį rašo organizatorius arba moderatorius */
const announcementSchema = new Schema(
  {
    tournament: { type: Schema.Types.ObjectId, ref: 'Tournament', required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    pinned: { type: Boolean, default: false },
  },
  baseOptions,
);

announcementSchema.index({ tournament: 1, pinned: -1, createdAt: -1 });

export type AnnouncementAttrs = InferSchemaType<typeof announcementSchema>;
export const Announcement = model('Announcement', announcementSchema);
