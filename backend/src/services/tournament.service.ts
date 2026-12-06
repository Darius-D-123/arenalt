import crypto from 'node:crypto';
import { Types } from 'mongoose';
import {
  Announcement,
  Comment,
  Follow,
  Game,
  Match,
  ModerationLog,
  Registration,
  Team,
  Tournament,
  User,
} from '../models';
import type { TournamentDoc, TournamentStatus } from '../models/Tournament';
import { uniqueSlug } from '../models/common';
import { MODERATION_ACTIONS } from '../models/ModerationLog';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { publish } from '../lib/events';
import { withLock } from '../lib/lock';
import { withTransaction } from '../lib/transaction';
import { buildBracket } from '../lib/bracket';
import { cached } from '../lib/cache';
import { canComment, canView, isAdmin, isOrganizer, isModerator, isParticipant, isStaff, type Viewer } from './access';
import { notify, notifyFollowers } from './notification.service';
import { escapeRegex } from './user.service';

const isObjectId = (s: string) => /^[0-9a-f]{24}$/i.test(s);

/** Prizinis fondas (lean() užklausos virtualių laukų neturi, todėl skaičiuojame patys) */
const withPrizePool = <T extends { prizes?: { amount?: number }[] }>(t: T) => ({
  ...t,
  prizePoolTotal: (t.prizes ?? []).reduce((sum, p) => sum + (p.amount ?? 0), 0),
});
const newInviteCode = () => crypto.randomBytes(4).toString('hex').toUpperCase();

export async function loadTournament(slugOrId: string): Promise<TournamentDoc> {
  const t = await Tournament.findOne(isObjectId(slugOrId) ? { _id: slugOrId } : { slug: slugOrId });
  if (!t) throw notFound('Turnyras');
  return t;
}

function assertStaff(t: TournamentDoc, viewer: Viewer) {
  if (!isStaff(t, viewer)) throw forbidden('Tai gali atlikti tik turnyro organizatorius arba moderatorius');
}

function assertOrganizer(t: TournamentDoc, viewer: Viewer) {
  if (!isOrganizer(t, viewer) && !isAdmin(viewer)) throw forbidden('Tai gali atlikti tik turnyro organizatorius');
}

async function log(
  t: { _id: unknown },
  actorId: string,
  action: (typeof MODERATION_ACTIONS)[number],
  details = '',
  target?: { type: string; id: unknown },
) {
  await ModerationLog.create({
    tournament: t._id,
    actor: actorId,
    action,
    details,
    targetType: target?.type ?? '',
    targetId: target?.id,
  });
}

/** Visi užregistruotų komandų sudėties nariai (pranešimams) */
async function participantUserIds(tournamentId: unknown, statuses = ['approved', 'pending']) {
  const regs = await Registration.find({ tournament: tournamentId, status: { $in: statuses } }).select('roster.user').lean();
  return regs.flatMap((r) => r.roster.map((x) => x.user));
}

const eventBase = (t: { _id: unknown; game: unknown }) => ({
  tournamentId: String(t._id),
  gameId: String((t.game as { _id?: unknown })?._id ?? t.game),
});

// ---------------------------------------------------------------- CRUD

export interface TournamentInput {
  name: string;
  gameId: string;
  description?: string;
  rules?: string;
  region?: string;
  bestOf?: number;
  finalBestOf?: number;
  maxTeams: number;
  visibility?: 'public' | 'private';
  requiresApproval?: boolean;
  commentPolicy?: 'everyone' | 'participants' | 'nobody';
  registrationClosesAt?: Date;
  startsAt: Date;
  location?: { type: 'online' | 'lan'; venue?: string; city?: string };
  prizes?: { place: number; amount: number; currency?: string }[];
  tags?: string[];
  openRegistration?: boolean;
}

export async function createTournament(userId: string, input: TournamentInput) {
  const game = await Game.findOne({ _id: input.gameId, isActive: true }).lean();
  if (!game) throw notFound('Žaidimas');
  if (input.registrationClosesAt && input.registrationClosesAt > input.startsAt) {
    throw badRequest('Registracija turi baigtis prieš turnyro pradžią');
  }
  const { gameId, openRegistration, ...rest } = input;
  const t = await Tournament.create({
    ...rest,
    game: gameId,
    slug: uniqueSlug(input.name),
    organizer: userId,
    status: openRegistration ? 'registration_open' : 'draft',
    inviteCode: input.visibility === 'private' ? newInviteCode() : undefined,
  });
  publish({ type: 'tournament.created', actorId: userId, entityType: 'tournament', entityId: t.id, ...eventBase(t) });
  return t.toJSON();
}

export async function listTournaments(
  filter: {
    game?: string;
    status?: string[];
    region?: string;
    q?: string;
    mine?: boolean;
    sort?: string;
    page: number;
    limit: number;
  },
  viewer: Viewer,
) {
  const query: Record<string, unknown> = {};
  if (filter.mine && viewer.id) {
    query.$or = [{ organizer: viewer.id }, { moderators: viewer.id }];
  } else {
    query.visibility = 'public';
  }
  if (filter.game) {
    const game = await Game.findOne(isObjectId(filter.game) ? { _id: filter.game } : { slug: filter.game }).lean();
    if (!game) return { items: [], total: 0 };
    query.game = game._id;
  }
  if (filter.status?.length) query.status = { $in: filter.status };
  // Juodraščiai viešame sąraše nerodomi
  if (!filter.mine) query.status = { ...(query.status as object), $ne: 'draft' };
  if (filter.region) query.region = filter.region;
  if (filter.q) query.name = { $regex: escapeRegex(filter.q), $options: 'i' };

  const sorts: Record<string, Record<string, 1 | -1>> = {
    startsAt: { startsAt: 1 },
    '-startsAt': { startsAt: -1 },
    '-createdAt': { createdAt: -1 },
    popular: { 'counters.views': -1 },
  };
  const [items, total] = await Promise.all([
    Tournament.find(query)
      .select('-inviteCode -rules')
      .populate('game', 'name slug')
      .populate('organizer', 'username')
      .populate('winner', 'name tag slug')
      .sort(sorts[filter.sort ?? '-startsAt'] ?? { startsAt: -1 })
      .skip((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .lean(),
    Tournament.countDocuments(query),
  ]);
  return { items: items.map(withPrizePool), total };
}

export async function getTournamentDetails(slugOrId: string, viewer: Viewer, code?: string) {
  const base = await loadTournament(slugOrId);
  // Privatus turnyras be teisių – elgiamės lyg jo nebūtų
  if (!(await canView(base, viewer, code))) throw notFound('Turnyras');

  const t = await Tournament.findById(base._id)
    .populate('game', 'name slug teamSize')
    .populate('organizer', 'username firstName lastName')
    .populate('moderators', 'username')
    .populate('winner', 'name tag slug')
    .populate('standings.team', 'name tag slug')
    .lean();
  if (!t) throw notFound('Turnyras');

  const staff = isStaff(base, viewer);
  const [participant, commentAllowed, following, myTeams] = await Promise.all([
    isParticipant(base._id, viewer.id),
    canComment(base, viewer),
    viewer.id ? Follow.exists({ user: viewer.id, targetType: 'tournament', targetId: base._id }) : null,
    viewer.id ? Team.find({ captain: viewer.id, game: base.game }).select('name tag slug').lean() : [],
  ]);
  const myRegistrations = myTeams.length
    ? await Registration.find({ tournament: base._id, team: { $in: myTeams.map((x) => x._id) } }).lean()
    : [];

  await Tournament.updateOne({ _id: base._id }, { $inc: { 'counters.views': 1 } });
  publish({ type: 'tournament.viewed', actorId: viewer.id, entityType: 'tournament', entityId: base.id, ...eventBase(base) });

  const { inviteCode, ...publicPart } = withPrizePool(t);
  return {
    ...publicPart,
    ...(staff ? { inviteCode } : {}),
    viewer: {
      isOrganizer: isOrganizer(base, viewer),
      isModerator: isModerator(base, viewer),
      isStaff: staff,
      isParticipant: participant,
      canComment: commentAllowed,
      isFollowing: Boolean(following),
      myTeams: myTeams.map((team) => ({
        ...team,
        registration: myRegistrations.find((r) => String(r.team) === String(team._id)) ?? null,
      })),
    },
  };
}

const LOCKED_AFTER_START = ['name', 'gameId', 'maxTeams', 'bestOf', 'finalBestOf', 'startsAt', 'registrationClosesAt', 'visibility', 'requiresApproval', 'prizes'];

export async function updateTournament(viewer: Viewer, id: string, input: Partial<TournamentInput>) {
  const t = await loadTournament(id);
  assertOrganizer(t, viewer);
  if (['in_progress', 'completed', 'cancelled'].includes(t.status)) {
    const locked = Object.keys(input).filter((k) => LOCKED_AFTER_START.includes(k));
    if (locked.length) throw conflict(`Prasidėjus turnyrui šių laukų keisti negalima: ${locked.join(', ')}`);
  }
  if (input.gameId && String(t.game) !== input.gameId) {
    if ((t.counters?.registeredTeams ?? 0) > 0) throw conflict('Žaidimo pakeisti negalima – jau yra registracijų');
    if (!(await Game.exists({ _id: input.gameId }))) throw notFound('Žaidimas');
  }
  if (input.maxTeams !== undefined && input.maxTeams < (t.counters?.registeredTeams ?? 0)) {
    throw badRequest(`Jau užsiregistravo ${t.counters?.registeredTeams} komandos – maks. skaičius negali būti mažesnis`);
  }
  const { gameId, openRegistration: _ignored, ...rest } = input;
  Object.assign(t, rest);
  if (gameId) t.game = new Types.ObjectId(gameId);
  if (t.visibility === 'private' && !t.inviteCode) t.inviteCode = newInviteCode();
  if (t.registrationClosesAt && t.registrationClosesAt > t.startsAt) {
    throw badRequest('Registracija turi baigtis prieš turnyro pradžią');
  }
  await t.save();
  publish({ type: 'tournament.updated', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t) });
  return t.toJSON();
}

const TRANSITIONS: Partial<Record<TournamentStatus, TournamentStatus[]>> = {
  draft: ['registration_open', 'cancelled'],
  registration_open: ['registration_closed', 'cancelled'],
  registration_closed: ['registration_open', 'cancelled'],
  in_progress: ['cancelled'],
};

export async function changeStatus(viewer: Viewer, id: string, status: TournamentStatus) {
  const t = await loadTournament(id);
  if (status === 'cancelled') assertOrganizer(t, viewer);
  else assertStaff(t, viewer);
  if (status === 'in_progress') throw badRequest('Turnyras pradedamas sugeneravus tinklelį');
  const from = t.status as TournamentStatus;
  if (!TRANSITIONS[from]?.includes(status)) throw conflict(`Negalima pakeisti būsenos iš „${from}“ į „${status}“`);

  t.status = status;
  await t.save();
  await log(t, viewer.id!, 'status_change', `${from} → ${status}`);

  if (status === 'cancelled') {
    await notifyFollowers(
      'tournament',
      t._id,
      { type: 'tournament_cancelled', title: `Turnyras „${t.name}“ atšauktas`, link: `/tournaments/${t.slug}` },
      { alsoNotify: await participantUserIds(t._id), exclude: viewer.id },
    );
  }
  publish({ type: 'tournament.status_changed', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t), data: { from, to: status } });
  return t.toJSON();
}

export async function deleteTournament(viewer: Viewer, id: string) {
  const t = await loadTournament(id);
  assertOrganizer(t, viewer);
  if (['in_progress', 'completed'].includes(t.status)) {
    throw conflict('Prasidėjusio arba pasibaigusio turnyro ištrinti negalima – galite jį atšaukti');
  }
  await withTransaction(async (session) => {
    const filter = { tournament: t._id };
    await Registration.deleteMany(filter, { session });
    await Match.deleteMany(filter, { session });
    await Comment.deleteMany(filter, { session });
    await Announcement.deleteMany(filter, { session });
    await ModerationLog.deleteMany(filter, { session });
    await Follow.deleteMany({ targetType: 'tournament', targetId: t._id }, { session });
    await Tournament.deleteOne({ _id: t._id }, { session });
  });
  publish({ type: 'tournament.deleted', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t) });
}

// ---------------------------------------------------------------- moderatoriai

export async function addModerator(viewer: Viewer, id: string, username: string) {
  const t = await loadTournament(id);
  assertOrganizer(t, viewer);
  const user = await User.findOne({ username: username.toLowerCase() }).lean();
  if (!user) throw notFound('Vartotojas');
  if (String(user._id) === String(t.organizer)) throw badRequest('Organizatorius jau turi visas teises');
  await Tournament.updateOne({ _id: t._id }, { $addToSet: { moderators: user._id } });
  await log(t, viewer.id!, 'add_moderator', user.username, { type: 'user', id: user._id });
  await notify([user._id], {
    type: 'moderator_added',
    title: `Jūs paskirtas turnyro „${t.name}“ moderatoriumi`,
    link: `/tournaments/${t.slug}`,
  });
  publish({ type: 'tournament.updated', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t) });
  return Tournament.findById(t._id).populate('moderators', 'username').select('moderators').lean();
}

export async function removeModerator(viewer: Viewer, id: string, userId: string) {
  const t = await loadTournament(id);
  assertOrganizer(t, viewer);
  await Tournament.updateOne({ _id: t._id }, { $pull: { moderators: new Types.ObjectId(userId) } });
  await log(t, viewer.id!, 'remove_moderator', '', { type: 'user', id: userId });
  publish({ type: 'tournament.updated', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t) });
}

// ---------------------------------------------------------------- registracijos

export async function listRegistrations(id: string, viewer: Viewer, status?: string) {
  const t = await loadTournament(id);
  if (!(await canView(t, viewer))) throw notFound('Turnyras');
  const staff = isStaff(t, viewer);
  const query: Record<string, unknown> = { tournament: t._id };
  // Laukiančias ir atmestas registracijas mato tik personalas
  if (staff) {
    if (status) query.status = status;
  } else {
    query.status = 'approved';
  }
  return Registration.find(query)
    .populate('team', 'name tag slug region stats')
    .populate('registeredBy', 'username')
    .sort({ seed: 1, createdAt: 1 })
    .lean();
}

/** FR5: registracija su Redis užraktu, kad nebūtų viršytas vietų skaičius */
export async function registerTeam(viewer: Viewer, id: string, teamId: string, inviteCode?: string) {
  const userId = viewer.id!;
  return withLock(`tournament:${id}:registrations`, async () => {
    const t = await loadTournament(id);
    if (t.status !== 'registration_open') throw conflict('Registracija į šį turnyrą neatidaryta');
    if (t.registrationClosesAt && t.registrationClosesAt < new Date()) throw conflict('Registracijos laikas baigėsi');
    if (t.visibility === 'private' && !isStaff(t, viewer) && inviteCode !== t.inviteCode) {
      throw forbidden('Privačiam turnyrui reikia teisingo kvietimo kodo');
    }

    const team = await Team.findById(teamId).populate('members.user', 'username');
    if (!team) throw notFound('Komanda');
    if (String(team.captain) !== userId) throw forbidden('Komandą registruoti gali tik jos kapitonas');
    if (String(team.game) !== String(t.game)) throw badRequest('Komandos žaidimas nesutampa su turnyro žaidimu');

    const game = await Game.findById(t.game).lean();
    const players = team.members.filter((m) => m.role !== 'coach');
    if (game && players.length < game.teamSize) {
      throw badRequest(`Komandoje turi būti bent ${game.teamSize} žaidėjai (dabar ${players.length})`);
    }

    const existing = await Registration.findOne({ tournament: t._id, team: team._id });
    if (existing && ['pending', 'approved'].includes(existing.status)) throw conflict('Komanda jau užregistruota');
    if (existing?.status === 'rejected') throw conflict('Šios komandos registracija buvo atmesta');

    const taken = await Registration.countDocuments({ tournament: t._id, status: { $in: ['pending', 'approved'] } });
    if (taken >= t.maxTeams) throw conflict('Nebėra laisvų vietų');

    const roster = team.members.map((m) => {
      const u = m.user as unknown as { _id: Types.ObjectId; username: string };
      return { user: u._id, username: u.username, role: m.role };
    });
    const status = t.requiresApproval ? 'pending' : 'approved';

    let reg;
    if (existing) {
      existing.set({ status, roster, registeredBy: userId, reviewedBy: undefined, reviewedAt: undefined });
      reg = await existing.save();
    } else {
      reg = await Registration.create({ tournament: t._id, team: team._id, registeredBy: userId, roster, status });
    }
    await Tournament.updateOne({ _id: t._id }, { $inc: { 'counters.registeredTeams': 1 } });

    if (status === 'pending') {
      await notify([t.organizer, ...t.moderators], {
        type: 'registration_pending',
        title: `Nauja registracija: ${team.name}`,
        body: `Komanda laukia patvirtinimo turnyre „${t.name}“`,
        link: `/tournaments/${t.slug}`,
      });
    }
    publish({ type: 'registration.created', actorId: userId, entityType: 'registration', entityId: reg.id, ...eventBase(t), data: { teamId: String(team._id), status } });
    return reg.toJSON();
  });
}

export async function reviewRegistration(viewer: Viewer, id: string, regId: string, decision: 'approved' | 'rejected') {
  return withLock(`tournament:${id}:registrations`, async () => {
    const t = await loadTournament(id);
    assertStaff(t, viewer);
    const reg = await Registration.findOne({ _id: regId, tournament: t._id }).populate('team', 'name captain slug');
    if (!reg) throw notFound('Registracija');
    if (reg.status !== 'pending') throw conflict('Registracija jau peržiūrėta');

    reg.status = decision;
    reg.reviewedBy = new Types.ObjectId(viewer.id);
    reg.reviewedAt = new Date();
    await reg.save();
    if (decision === 'rejected') await Tournament.updateOne({ _id: t._id }, { $inc: { 'counters.registeredTeams': -1 } });

    const team = reg.team as unknown as { name: string; captain: Types.ObjectId };
    await log(t, viewer.id!, decision === 'approved' ? 'approve_registration' : 'reject_registration', team.name, { type: 'registration', id: reg._id });
    await notify(reg.roster.map((r) => r.user), {
      type: decision === 'approved' ? 'registration_approved' : 'registration_rejected',
      title: decision === 'approved' ? `Registracija į „${t.name}“ patvirtinta` : `Registracija į „${t.name}“ atmesta`,
      link: `/tournaments/${t.slug}`,
    });
    publish({ type: 'registration.reviewed', actorId: viewer.id, entityType: 'registration', entityId: reg.id, ...eventBase(t), data: { decision } });
    return reg.toJSON();
  });
}

export async function withdrawRegistration(viewer: Viewer, id: string, regId: string) {
  return withLock(`tournament:${id}:registrations`, async () => {
    const t = await loadTournament(id);
    const reg = await Registration.findOne({ _id: regId, tournament: t._id }).populate('team', 'name captain');
    if (!reg) throw notFound('Registracija');
    const team = reg.team as unknown as { name: string; captain: Types.ObjectId };
    const captain = String(team.captain) === viewer.id;
    const staff = isStaff(t, viewer);
    if (!captain && !staff) throw forbidden();
    if (!['pending', 'approved'].includes(reg.status)) throw conflict('Registracija jau neaktyvi');
    if (!['registration_open', 'registration_closed', 'draft'].includes(t.status)) {
      throw conflict('Prasidėjus turnyrui registracijos atšaukti negalima');
    }
    reg.status = 'withdrawn';
    await reg.save();
    await Tournament.updateOne({ _id: t._id }, { $inc: { 'counters.registeredTeams': -1 } });
    if (!captain) await log(t, viewer.id!, 'remove_registration', team.name, { type: 'registration', id: reg._id });
    publish({ type: 'registration.withdrawn', actorId: viewer.id, entityType: 'registration', entityId: reg.id, ...eventBase(t) });
    return reg.toJSON();
  });
}

// ---------------------------------------------------------------- tinklelis

/** FR6: vienos eliminacijos tinklelio generavimas (transakcija + užraktas) */
export async function generateBracket(viewer: Viewer, id: string, seeding: 'random' | 'ranked' = 'random') {
  const result = await withLock(`tournament:${id}:registrations`, async () => {
    const t = await loadTournament(id);
    assertStaff(t, viewer);
    if (!['registration_open', 'registration_closed'].includes(t.status)) {
      throw conflict('Tinklelį galima generuoti tik prieš turnyro pradžią');
    }
    if (await Match.exists({ tournament: t._id })) throw conflict('Tinklelis jau sugeneruotas');

    const approved = await Registration.find({ tournament: t._id, status: 'approved' }).populate('team', 'stats');
    if (approved.length < 2) throw badRequest('Tinkleliui reikia bent 2 patvirtintų komandų');

    let ordered = [...approved];
    if (seeding === 'ranked') {
      const stat = (r: (typeof approved)[number]) => (r.team as unknown as { stats: { tournamentsWon: number; matchesWon: number } }).stats;
      ordered.sort((a, b) => stat(b).tournamentsWon - stat(a).tournamentsWon || stat(b).matchesWon - stat(a).matchesWon);
    } else {
      ordered = ordered
        .map((r) => ({ r, k: Math.random() }))
        .sort((a, b) => a.k - b.k)
        .map((x) => x.r);
    }
    const teamIds = ordered.map((r) => (r.team as unknown as { _id: Types.ObjectId })._id);
    const slots = buildBracket(teamIds);
    const totalRounds = Math.max(...slots.map((s) => s.round));
    const now = new Date();
    const start = t.startsAt > now ? t.startsAt : now;

    // Iš anksto sukuriame ID, kad mačai galėtų rodyti į kitą tinklelio mačą
    const ids = new Map(slots.map((s) => [`${s.round}:${s.position}`, new Types.ObjectId()]));
    const docs = slots.map((s) => ({
      _id: ids.get(`${s.round}:${s.position}`)!,
      tournament: t._id,
      round: s.round,
      position: s.position,
      label: s.label,
      teamA: s.teamA,
      teamB: s.teamB,
      bestOf: s.round === totalRounds ? t.finalBestOf : t.bestOf,
      scheduledAt: new Date(start.getTime() + (s.round - 1) * 60 * 60 * 1000),
      nextMatch: s.next ? ids.get(`${s.next.round}:${s.next.position}`)! : null,
      nextSlot: s.next?.slot ?? null,
      status: 'pending' as string,
      isBye: false,
      winner: null as Types.ObjectId | null,
      completedAt: undefined as Date | undefined,
    }));
    const byId = new Map(docs.map((d) => [String(d._id), d]));

    // „Bye“: komanda be varžovo iškart pereina į kitą raundą
    for (const d of docs.filter((x) => x.round === 1)) {
      if (d.teamA && d.teamB) d.status = 'ready';
      else if (d.teamA && !d.teamB) {
        Object.assign(d, { status: 'completed', isBye: true, winner: d.teamA, completedAt: now });
        const next = d.nextMatch ? byId.get(String(d.nextMatch)) : undefined;
        if (next) {
          if (d.nextSlot === 'A') next.teamA = d.teamA;
          else next.teamB = d.teamA;
        }
      }
    }
    for (const d of docs.filter((x) => x.round === 2)) {
      if (d.teamA && d.teamB) d.status = 'ready';
    }

    await withTransaction(async (session) => {
      await Match.insertMany(docs, { session });
      await Registration.bulkWrite(
        ordered.map((r, i) => ({ updateOne: { filter: { _id: r._id }, update: { $set: { seed: i + 1 } } } })),
        { session },
      );
      // Nepatvirtintos registracijos atmetamos automatiškai
      const pending = await Registration.updateMany(
        { tournament: t._id, status: 'pending' },
        { $set: { status: 'rejected', reviewedBy: viewer.id, reviewedAt: now } },
        { session },
      );
      await Tournament.updateOne(
        { _id: t._id },
        {
          $set: { status: 'in_progress', startedAt: now },
          $inc: { 'counters.registeredTeams': -pending.modifiedCount },
        },
        { session },
      );
    });
    await log(t, viewer.id!, 'generate_bracket', `${approved.length} komandos, ${seeding}`);
    return { t, teams: approved.length, matches: docs.length };
  });

  const { t } = result;
  await notifyFollowers(
    'tournament',
    t._id,
    { type: 'tournament_started', title: `Turnyras „${t.name}“ prasidėjo!`, body: 'Tinklelis sugeneruotas.', link: `/tournaments/${t.slug}` },
    { alsoNotify: await participantUserIds(t._id, ['approved']) },
  );
  publish({ type: 'bracket.generated', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t), data: { teams: result.teams } });
  publish({ type: 'tournament.status_changed', actorId: viewer.id, entityType: 'tournament', entityId: t.id, ...eventBase(t), data: { from: t.status, to: 'in_progress' } });
  return (await getBracket(t.id, viewer)).value;
}

/** Tinklelis: teisės tikrinamos visada, o pats tinklelis saugomas Redis cache (žyma tournament:<id>) */
export async function getBracket(id: string, viewer: Viewer) {
  const t = await loadTournament(id);
  if (!(await canView(t, viewer))) throw notFound('Turnyras');
  return cached(`bracket:${t.id}`, 300, [`tournament:${t.id}`], () => buildBracketView(t));
}

async function buildBracketView(t: TournamentDoc) {
  const matches = await Match.find({ tournament: t._id })
    .select('-reports')
    .populate('teamA teamB winner', 'name tag slug')
    .sort({ round: 1, position: 1 })
    .lean();
  const rounds = new Map<number, { round: number; label: string; matches: typeof matches }>();
  for (const m of matches) {
    if (!rounds.has(m.round)) rounds.set(m.round, { round: m.round, label: m.label, matches: [] });
    rounds.get(m.round)!.matches.push(m);
  }
  return { tournament: { _id: t._id, name: t.name, slug: t.slug, status: t.status }, rounds: [...rounds.values()] };
}

// ---------------------------------------------------------------- skelbimai ir žurnalas

export async function listAnnouncements(id: string, viewer: Viewer) {
  const t = await loadTournament(id);
  if (!(await canView(t, viewer))) throw notFound('Turnyras');
  return Announcement.find({ tournament: t._id }).populate('author', 'username').sort({ pinned: -1, createdAt: -1 }).lean();
}

export async function createAnnouncement(viewer: Viewer, id: string, input: { title: string; body: string; pinned?: boolean }) {
  const t = await loadTournament(id);
  assertStaff(t, viewer);
  const a = await Announcement.create({ ...input, tournament: t._id, author: viewer.id });
  await log(t, viewer.id!, 'post_announcement', input.title, { type: 'announcement', id: a._id });
  await notifyFollowers(
    'tournament',
    t._id,
    { type: 'announcement', title: `${t.name}: ${input.title}`, body: input.body.slice(0, 200), link: `/tournaments/${t.slug}` },
    { exclude: viewer.id },
  );
  publish({ type: 'announcement.created', actorId: viewer.id, entityType: 'announcement', entityId: a.id, ...eventBase(t) });
  return a.toJSON();
}

export async function deleteAnnouncement(viewer: Viewer, id: string, announcementId: string) {
  const t = await loadTournament(id);
  assertStaff(t, viewer);
  const res = await Announcement.deleteOne({ _id: announcementId, tournament: t._id });
  if (!res.deletedCount) throw notFound('Skelbimas');
  await log(t, viewer.id!, 'delete_announcement', '', { type: 'announcement', id: announcementId });
}

export async function moderationLog(id: string, viewer: Viewer) {
  const t = await loadTournament(id);
  assertStaff(t, viewer);
  return ModerationLog.find({ tournament: t._id }).populate('actor', 'username').sort({ createdAt: -1 }).limit(200).lean();
}
