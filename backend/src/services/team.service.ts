import { Types } from 'mongoose';
import { Follow, Game, Match, Registration, Team, TeamInvitation, User } from '../models';
import type { TeamDoc } from '../models/Team';
import { uniqueSlug } from '../models/common';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { publish } from '../lib/events';
import { withLock } from '../lib/lock';
import { withTransaction } from '../lib/transaction';
import { notify } from './notification.service';
import { escapeRegex } from './user.service';

const isObjectId = (s: string) => /^[0-9a-f]{24}$/i.test(s);

export async function findTeam(slugOrId: string): Promise<TeamDoc> {
  const team = await Team.findOne(isObjectId(slugOrId) ? { _id: slugOrId } : { slug: slugOrId });
  if (!team) throw notFound('Komanda');
  return team;
}

const isCaptain = (team: { captain: unknown }, userId: string) => String(team.captain) === userId;

function assertCaptain(team: { captain: unknown }, userId: string) {
  if (!isCaptain(team, userId)) throw forbidden('Tai gali atlikti tik komandos kapitonas');
}

/** Kiek narių (be trenerių) gali būti komandoje */
async function capacityOf(team: TeamDoc) {
  const game = await Game.findById(team.game).lean();
  if (!game) throw notFound('Žaidimas');
  const active = team.members.filter((m) => m.role !== 'coach').length;
  return { game, active, capacity: game.teamSize + game.maxSubstitutes };
}

async function assertNotInTeamForGame(userId: string | Types.ObjectId, gameId: unknown, self = false) {
  if (await Team.exists({ game: gameId, 'members.user': userId })) {
    throw conflict(self ? 'Jūs jau priklausote komandai šiame žaidime' : 'Vartotojas jau priklauso komandai šiame žaidime');
  }
}

function duplicateToConflict(err: unknown): never {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  if (e?.code === 11000) {
    if (e.keyPattern && 'name' in e.keyPattern) throw conflict('Komanda tokiu pavadinimu šiame žaidime jau yra');
    if (e.keyPattern && 'members.user' in e.keyPattern) throw conflict('Vartotojas jau priklauso komandai šiame žaidime');
  }
  throw err;
}

export async function createTeam(
  userId: string,
  input: { name: string; tag: string; gameId: string; description?: string; region?: string },
) {
  const game = await Game.findOne({ _id: input.gameId, isActive: true }).lean();
  if (!game) throw notFound('Žaidimas');
  await assertNotInTeamForGame(userId, game._id, true);
  try {
    const team = await Team.create({
      name: input.name,
      tag: input.tag,
      slug: uniqueSlug(input.name),
      game: game._id,
      captain: userId,
      members: [{ user: userId, role: 'captain' }],
      description: input.description ?? '',
      region: input.region ?? 'LT',
    });
    publish({ type: 'team.created', actorId: userId, entityType: 'team', entityId: team.id, gameId: String(game._id) });
    return team.toJSON();
  } catch (err) {
    duplicateToConflict(err);
  }
}

export async function listTeams(filter: {
  game?: string;
  region?: string;
  recruiting?: boolean;
  q?: string;
  page: number;
  limit: number;
}) {
  const query: Record<string, unknown> = {};
  if (filter.game) {
    const game = await Game.findOne(isObjectId(filter.game) ? { _id: filter.game } : { slug: filter.game }).lean();
    if (!game) return { items: [], total: 0 };
    query.game = game._id;
  }
  if (filter.region) query.region = filter.region;
  if (filter.recruiting !== undefined) query.isRecruiting = filter.recruiting;
  if (filter.q) query.name = { $regex: escapeRegex(filter.q), $options: 'i' };

  const [items, total] = await Promise.all([
    Team.find(query)
      .populate('game', 'name slug teamSize')
      .populate('captain', 'username')
      .sort({ 'stats.matchesWon': -1, createdAt: -1 })
      .skip((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .lean(),
    Team.countDocuments(query),
  ]);
  return { items: items.map((t) => ({ ...t, membersCount: t.members.length })), total };
}

export async function getTeam(slugOrId: string, viewerId?: string) {
  const base = await findTeam(slugOrId);
  const team = await Team.findById(base._id)
    .populate('game', 'name slug teamSize maxSubstitutes')
    .populate('members.user', 'username firstName lastName country')
    .lean();
  if (!team) throw notFound('Komanda');

  const [registrations, recentMatches, followers, isFollowing, pendingRequest] = await Promise.all([
    Registration.find({ team: team._id, status: { $in: ['pending', 'approved'] } })
      .populate('tournament', 'name slug status startsAt visibility')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Match.find({ $or: [{ teamA: team._id }, { teamB: team._id }], status: 'completed', isBye: false })
      .populate('teamA teamB winner', 'name tag slug')
      .populate('tournament', 'name slug')
      .sort({ completedAt: -1 })
      .limit(10)
      .lean(),
    Follow.countDocuments({ targetType: 'team', targetId: team._id }),
    viewerId ? Follow.exists({ user: viewerId, targetType: 'team', targetId: team._id }) : null,
    viewerId ? TeamInvitation.exists({ team: team._id, user: viewerId, type: 'request', status: 'pending' }) : null,
  ]);

  publish({ type: 'team.viewed', actorId: viewerId, entityType: 'team', entityId: String(team._id), gameId: String((team.game as { _id: unknown })._id) });

  const memberIds = team.members.map((m) => String((m.user as { _id: unknown })._id));
  return {
    ...team,
    // Privačių turnyrų registracijos rodomos tik komandos nariams
    registrations: registrations.filter(
      (r) => (r.tournament as { visibility?: string })?.visibility === 'public' || (viewerId && memberIds.includes(viewerId)),
    ),
    recentMatches,
    followers,
    viewer: {
      isMember: viewerId ? memberIds.includes(viewerId) : false,
      isCaptain: viewerId ? isCaptain(team, viewerId) : false,
      isFollowing: Boolean(isFollowing),
      hasPendingRequest: Boolean(pendingRequest),
    },
  };
}

export async function updateTeam(
  userId: string,
  teamId: string,
  input: Partial<{ name: string; description: string; region: string; isRecruiting: boolean }>,
) {
  const team = await findTeam(teamId);
  assertCaptain(team, userId);
  Object.assign(team, input);
  try {
    await team.save();
  } catch (err) {
    duplicateToConflict(err);
  }
  publish({ type: 'team.updated', actorId: userId, entityType: 'team', entityId: team.id, gameId: String(team.game) });
  return team.toJSON();
}

export async function deleteTeam(userId: string, teamId: string) {
  const team = await findTeam(teamId);
  assertCaptain(team, userId);
  const active = await Registration.find({ team: team._id, status: { $in: ['pending', 'approved'] } })
    .populate('tournament', 'status')
    .lean();
  const blocking = active.filter((r) => !['completed', 'cancelled'].includes((r.tournament as { status?: string })?.status ?? ''));
  if (blocking.length) throw conflict('Komanda dalyvauja aktyviame turnyre – pirmiausia atšaukite registraciją');

  await withTransaction(async (session) => {
    await Team.deleteOne({ _id: team._id }, { session });
    await TeamInvitation.updateMany({ team: team._id, status: 'pending' }, { $set: { status: 'cancelled' } }, { session });
    await Follow.deleteMany({ targetType: 'team', targetId: team._id }, { session });
  });
  publish({ type: 'team.deleted', actorId: userId, entityType: 'team', entityId: team.id, gameId: String(team.game) });
}

export async function inviteUser(captainId: string, teamId: string, username: string, message = '') {
  const team = await findTeam(teamId);
  assertCaptain(team, captainId);
  const user = await User.findOne({ username: username.toLowerCase() }).lean();
  if (!user || user.isBlocked) throw notFound('Vartotojas');
  if (team.members.some((m) => String(m.user) === String(user._id))) throw conflict('Vartotojas jau yra komandos narys');
  await assertNotInTeamForGame(user._id, team.game);
  const { active, capacity } = await capacityOf(team);
  if (active >= capacity) throw conflict('Komanda pilna');

  const existing = await TeamInvitation.findOne({ team: team._id, user: user._id, status: 'pending' }).lean();
  if (existing) throw conflict('Šiam vartotojui jau yra laukiantis kvietimas arba prašymas');

  const inv = await TeamInvitation.create({
    team: team._id,
    user: user._id,
    type: 'invite',
    message,
    createdBy: captainId,
  });
  await notify([user._id], {
    type: 'team_invite',
    title: `Kvietimas į komandą ${team.name}`,
    body: message || `Komandos ${team.name} [${team.tag}] kapitonas kviečia prisijungti.`,
    link: `/teams/${team.slug}`,
  });
  publish({ type: 'invitation.created', actorId: captainId, entityType: 'invitation', entityId: inv.id, gameId: String(team.game) });
  return inv.toJSON();
}

export async function requestToJoin(userId: string, teamId: string, message = '') {
  const team = await findTeam(teamId);
  if (!team.isRecruiting) throw forbidden('Komanda šiuo metu narių neieško');
  if (team.members.some((m) => String(m.user) === userId)) throw conflict('Jūs jau esate komandos narys');
  await assertNotInTeamForGame(userId, team.game, true);
  const { active, capacity } = await capacityOf(team);
  if (active >= capacity) throw conflict('Komanda pilna');
  const existing = await TeamInvitation.findOne({ team: team._id, user: userId, status: 'pending' }).lean();
  if (existing) throw conflict('Jau yra laukiantis kvietimas arba prašymas');

  const inv = await TeamInvitation.create({ team: team._id, user: userId, type: 'request', message, createdBy: userId });
  const user = await User.findById(userId).select('username').lean();
  await notify([team.captain], {
    type: 'join_request',
    title: `${user?.username} nori prisijungti prie ${team.name}`,
    body: message,
    link: `/teams/${team.slug}`,
  });
  publish({ type: 'invitation.created', actorId: userId, entityType: 'invitation', entityId: inv.id, gameId: String(team.game) });
  return inv.toJSON();
}

export async function listTeamInvitations(captainId: string, teamId: string, status = 'pending') {
  const team = await findTeam(teamId);
  assertCaptain(team, captainId);
  return TeamInvitation.find({ team: team._id, status })
    .populate('user', 'username firstName lastName')
    .sort({ createdAt: -1 })
    .lean();
}

export async function myInvitations(userId: string) {
  return TeamInvitation.find({ user: userId, status: 'pending' })
    .populate({ path: 'team', select: 'name tag slug game', populate: { path: 'game', select: 'name slug' } })
    .sort({ createdAt: -1 })
    .lean();
}

/** Kvietimo / prašymo atsakymas. Priėmimas – transakcija + Redis užraktas komandai (vietų skaičius) */
export async function respondInvitation(userId: string, invitationId: string, accept: boolean) {
  const inv = await TeamInvitation.findById(invitationId);
  if (!inv) throw notFound('Kvietimas');
  if (inv.status !== 'pending') throw conflict('Kvietimas jau atsakytas');
  const team = await findTeam(String(inv.team));
  const canRespond = inv.type === 'invite' ? String(inv.user) === userId : isCaptain(team, userId);
  if (!canRespond) throw forbidden();

  const otherParty = inv.type === 'invite' ? inv.createdBy : inv.user;

  if (!accept) {
    inv.status = 'declined';
    inv.respondedBy = new Types.ObjectId(userId);
    inv.respondedAt = new Date();
    await inv.save();
    await notify([otherParty], {
      type: 'invitation_declined',
      title: inv.type === 'invite' ? `Kvietimas į ${team.name} atmestas` : `Prašymas prisijungti prie ${team.name} atmestas`,
      link: `/teams/${team.slug}`,
    });
    publish({ type: 'invitation.responded', actorId: userId, entityType: 'invitation', entityId: inv.id, data: { accepted: false } });
    return inv.toJSON();
  }

  await withLock(`team:${team.id}`, async () => {
    try {
      await withTransaction(async (session) => {
        const fresh = await Team.findById(team._id).session(session);
        if (!fresh) throw notFound('Komanda');
        const { game, active, capacity } = await capacityOf(fresh);
        if (active >= capacity) throw conflict('Komanda pilna');
        const players = fresh.members.filter((m) => m.role === 'captain' || m.role === 'player').length;
        fresh.members.push({ user: inv.user, role: players < game.teamSize ? 'player' : 'substitute', joinedAt: new Date() });
        await fresh.save({ session });

        inv.status = 'accepted';
        inv.respondedBy = new Types.ObjectId(userId);
        inv.respondedAt = new Date();
        await inv.save({ session });

        // Kiti laukiantys kvietimai į to paties žaidimo komandas nebegalioja
        const sameGameTeams = await Team.find({ game: fresh.game }).select('_id').session(session).lean();
        await TeamInvitation.updateMany(
          { user: inv.user, status: 'pending', team: { $in: sameGameTeams.map((t) => t._id) }, _id: { $ne: inv._id } },
          { $set: { status: 'cancelled' } },
          { session },
        );
      });
    } catch (err) {
      duplicateToConflict(err);
    }
  });

  await notify([otherParty], {
    type: 'invitation_accepted',
    title: inv.type === 'invite' ? `Kvietimas į ${team.name} priimtas` : `Jūsų prašymas prisijungti prie ${team.name} patvirtintas`,
    link: `/teams/${team.slug}`,
  });
  publish({ type: 'invitation.responded', actorId: userId, entityType: 'invitation', entityId: inv.id, data: { accepted: true } });
  publish({ type: 'team.member_joined', actorId: String(inv.user), entityType: 'team', entityId: team.id, gameId: String(team.game) });
  return inv.toJSON();
}

export async function cancelInvitation(userId: string, invitationId: string) {
  const inv = await TeamInvitation.findById(invitationId);
  if (!inv) throw notFound('Kvietimas');
  if (inv.status !== 'pending') throw conflict('Kvietimas jau atsakytas');
  if (String(inv.createdBy) !== userId) throw forbidden();
  inv.status = 'cancelled';
  await inv.save();
  return inv.toJSON();
}

export async function removeMember(actorId: string, teamId: string, memberId: string) {
  const team = await findTeam(teamId);
  const leaving = actorId === memberId;
  if (!team.members.some((m) => String(m.user) === memberId)) throw notFound('Narys');
  if (String(team.captain) === memberId) {
    throw badRequest('Kapitonas negali palikti komandos – perduokite kapitono teises arba ištrinkite komandą');
  }
  if (!leaving) assertCaptain(team, actorId);

  await Team.updateOne({ _id: team._id }, { $pull: { members: { user: new Types.ObjectId(memberId) } } });
  if (!leaving) {
    await notify([memberId], { type: 'removed_from_team', title: `Jūs pašalintas iš komandos ${team.name}`, link: `/teams/${team.slug}` });
  }
  publish({ type: 'team.member_left', actorId, entityType: 'team', entityId: team.id, gameId: String(team.game) });
  return { removed: memberId };
}

export async function changeMemberRole(captainId: string, teamId: string, memberId: string, role: 'player' | 'substitute' | 'coach') {
  const team = await findTeam(teamId);
  assertCaptain(team, captainId);
  const member = team.members.find((m) => String(m.user) === memberId);
  if (!member) throw notFound('Narys');
  if (member.role === 'captain') throw badRequest('Kapitono vaidmens pakeisti negalima – naudokite kapitono perdavimą');
  if (role !== 'coach' && member.role === 'coach') {
    const { active, capacity } = await capacityOf(team);
    if (active >= capacity) throw conflict('Komanda pilna');
  }
  member.role = role;
  await team.save();
  publish({ type: 'team.updated', actorId: captainId, entityType: 'team', entityId: team.id, gameId: String(team.game) });
  return team.toJSON();
}

export async function transferCaptain(captainId: string, teamId: string, newCaptainId: string) {
  const team = await findTeam(teamId);
  assertCaptain(team, captainId);
  const next = team.members.find((m) => String(m.user) === newCaptainId);
  if (!next) throw notFound('Narys');
  const current = team.members.find((m) => String(m.user) === captainId);
  if (current) current.role = 'player';
  next.role = 'captain';
  team.captain = next.user;
  await team.save();
  publish({ type: 'team.updated', actorId: captainId, entityType: 'team', entityId: team.id, gameId: String(team.game) });
  return team.toJSON();
}
