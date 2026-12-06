import { Follow, Game, Team, Tournament } from '../models';
import type { FollowTarget } from '../models/Follow';
import { conflict, notFound } from '../lib/errors';
import { publish } from '../lib/events';
import { canView, type Viewer } from './access';

async function assertTarget(viewer: Viewer, targetType: FollowTarget, targetId: string) {
  if (targetType === 'tournament') {
    const t = await Tournament.findById(targetId);
    if (!t || !(await canView(t, viewer))) throw notFound('Turnyras');
    return { gameId: String(t.game), tournamentId: String(t._id) };
  }
  if (targetType === 'team') {
    const team = await Team.findById(targetId).lean();
    if (!team) throw notFound('Komanda');
    return { gameId: String(team.game) };
  }
  const game = await Game.findById(targetId).lean();
  if (!game) throw notFound('Žaidimas');
  return { gameId: String(game._id) };
}

/** FR9: sekti galima tik vieną kartą – tai užtikrina unikalus indeksas {user, targetType, targetId} */
export async function follow(viewer: Viewer, targetType: FollowTarget, targetId: string) {
  const ctx = await assertTarget(viewer, targetType, targetId);
  try {
    const f = await Follow.create({ user: viewer.id, targetType, targetId });
    if (targetType === 'tournament') await Tournament.updateOne({ _id: targetId }, { $inc: { 'counters.followers': 1 } });
    publish({ type: 'follow.created', actorId: viewer.id, entityType: 'follow', entityId: targetId, ...ctx, data: { targetType } });
    return f.toJSON();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('Jūs jau sekate šį objektą');
    throw err;
  }
}

export async function unfollow(viewer: Viewer, targetType: FollowTarget, targetId: string) {
  const res = await Follow.deleteOne({ user: viewer.id, targetType, targetId });
  if (!res.deletedCount) throw notFound('Sekimas');
  if (targetType === 'tournament') await Tournament.updateOne({ _id: targetId }, { $inc: { 'counters.followers': -1 } });
  publish({ type: 'follow.deleted', actorId: viewer.id, entityType: 'follow', entityId: targetId, data: { targetType } });
}

export async function listMine(userId: string, targetType?: FollowTarget) {
  const follows = await Follow.find({ user: userId, ...(targetType ? { targetType } : {}) })
    .sort({ createdAt: -1 })
    .lean();
  const ids = (type: FollowTarget) => follows.filter((f) => f.targetType === type).map((f) => f.targetId);
  const [tournaments, teams, games] = await Promise.all([
    Tournament.find({ _id: { $in: ids('tournament') } }).select('name slug status startsAt game').populate('game', 'name slug').lean(),
    Team.find({ _id: { $in: ids('team') } }).select('name tag slug game').populate('game', 'name slug').lean(),
    Game.find({ _id: { $in: ids('game') } }).select('name slug').lean(),
  ]);
  return { tournaments, teams, games };
}
