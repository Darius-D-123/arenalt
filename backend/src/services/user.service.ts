import { Types } from 'mongoose';
import { Game, Team, User } from '../models';
import { badRequest, notFound } from '../lib/errors';
import { publish } from '../lib/events';
import { revokeAllSessions } from './auth.service';

export async function getMe(userId: string) {
  const user = await User.findById(userId).populate('gameAccounts.game', 'name slug').lean({ virtuals: true });
  if (!user) throw notFound('Vartotojas');
  const teams = await Team.find({ 'members.user': userId })
    .select('name tag slug game captain members region')
    .populate('game', 'name slug teamSize')
    .lean();
  return { ...user, teams };
}

export async function updateMe(
  userId: string,
  input: Partial<{ firstName: string; lastName: string; bio: string; country: string }>,
) {
  const user = await User.findByIdAndUpdate(userId, { $set: input }, { new: true, runValidators: true }).lean();
  if (!user) throw notFound('Vartotojas');
  publish({ type: 'user.updated', actorId: userId, entityType: 'user', entityId: userId });
  return user;
}

/** Pakeičia visą žaidimų paskyrų sąrašą (vienas įrašas vienam žaidimui) */
export async function setGameAccounts(
  userId: string,
  accounts: { gameId: string; nickname: string; rank?: string }[],
) {
  const gameIds = accounts.map((a) => a.gameId);
  if (new Set(gameIds).size !== gameIds.length) throw badRequest('Vienam žaidimui galima nurodyti tik vieną paskyrą');
  const found = await Game.countDocuments({ _id: { $in: gameIds } });
  if (found !== gameIds.length) throw badRequest('Nurodytas neegzistuojantis žaidimas');

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        gameAccounts: accounts.map((a) => ({
          game: new Types.ObjectId(a.gameId),
          nickname: a.nickname,
          rank: a.rank ?? '',
        })),
      },
    },
    { new: true, runValidators: true },
  )
    .populate('gameAccounts.game', 'name slug')
    .lean();
  if (!user) throw notFound('Vartotojas');
  publish({ type: 'user.updated', actorId: userId, entityType: 'user', entityId: userId });
  return user;
}

/** Viešas profilis (be el. pašto ir gimimo metų) */
export async function getPublicProfile(username: string, viewerId?: string) {
  const user = await User.findOne({ username: username.toLowerCase() })
    .select('username firstName lastName country bio gameAccounts stats createdAt')
    .populate('gameAccounts.game', 'name slug')
    .lean();
  if (!user) throw notFound('Vartotojas');
  const teams = await Team.find({ 'members.user': user._id })
    .select('name tag slug game region members')
    .populate('game', 'name slug')
    .lean();
  publish({ type: 'user.viewed', actorId: viewerId, entityType: 'user', entityId: String(user._id) });
  return {
    ...user,
    teams: teams.map((t) => ({
      _id: t._id,
      name: t.name,
      tag: t.tag,
      slug: t.slug,
      game: t.game,
      region: t.region,
      role: t.members.find((m) => String(m.user) === String(user._id))?.role,
    })),
  };
}

export async function listUsers(q: string | undefined, page: number, limit: number) {
  const filter = q
    ? {
        $or: [
          { username: { $regex: escapeRegex(q.toLowerCase()) } },
          { email: { $regex: escapeRegex(q.toLowerCase()) } },
        ],
      }
    : {};
  const [items, total] = await Promise.all([
    User.find(filter)
      .select('username email firstName lastName role isBlocked createdAt lastLoginAt')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  return { items, total };
}

export async function setBlocked(userId: string, blocked: boolean) {
  const user = await User.findByIdAndUpdate(userId, { $set: { isBlocked: blocked } }, { new: true }).lean();
  if (!user) throw notFound('Vartotojas');
  let revokedSessions = 0;
  if (blocked) revokedSessions = await revokeAllSessions(userId);
  publish({ type: 'user.updated', entityType: 'user', entityId: userId });
  return { user, revokedSessions };
}

export function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
