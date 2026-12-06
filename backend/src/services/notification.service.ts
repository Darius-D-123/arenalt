import { Types, type ClientSession } from 'mongoose';
import { Follow, Notification } from '../models';
import type { FollowTarget } from '../models/Follow';
import { NOTIFICATION_TYPES } from '../models/Notification';

type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationInput {
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
}

/** Sukuria pranešimą keliems vartotojams (be dublikatų, išskyrus `exclude`) */
export async function notify(
  userIds: (string | Types.ObjectId)[],
  input: NotificationInput,
  opts: { exclude?: string; session?: ClientSession } = {},
) {
  const unique = [...new Set(userIds.map(String))].filter((id) => id !== opts.exclude);
  if (!unique.length) return 0;
  await Notification.insertMany(
    unique.map((user) => ({ user, ...input })),
    { session: opts.session },
  );
  return unique.length;
}

/** Pranešimas visiems objekto sekėjams */
export async function notifyFollowers(
  targetType: FollowTarget,
  targetId: string | Types.ObjectId,
  input: NotificationInput,
  opts: { exclude?: string; alsoNotify?: (string | Types.ObjectId)[] } = {},
) {
  const followers = await Follow.find({ targetType, targetId }).select('user').lean();
  return notify([...followers.map((f) => f.user), ...(opts.alsoNotify ?? [])], input, { exclude: opts.exclude });
}

export async function listMine(userId: string, onlyUnread: boolean, page: number, limit: number) {
  const filter = { user: userId, ...(onlyUnread ? { isRead: false } : {}) };
  const [items, total, unread] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: userId, isRead: false }),
  ]);
  return { items, total, unread };
}

export async function markRead(userId: string, ids?: string[]) {
  const filter = { user: userId, isRead: false, ...(ids?.length ? { _id: { $in: ids } } : {}) };
  const res = await Notification.updateMany(filter, { $set: { isRead: true } });
  return { updated: res.modifiedCount };
}
