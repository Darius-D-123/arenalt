import { Types, type ClientSession } from 'mongoose';
import { Match, ModerationLog, Registration, Team, Tournament, User } from '../models';
import type { MatchDoc } from '../models/Match';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { publish } from '../lib/events';
import { withLock } from '../lib/lock';
import { withTransaction } from '../lib/transaction';
import { isValidSeriesScore, placementForLoss } from '../lib/bracket';
import { canView, isStaff, type Viewer } from './access';
import { notify, notifyFollowers } from './notification.service';

async function loadMatch(id: string): Promise<MatchDoc> {
  const m = await Match.findById(id);
  if (!m) throw notFound('Mačas');
  return m;
}

async function loadTournamentOf(m: { tournament: unknown }) {
  const t = await Tournament.findById(m.tournament);
  if (!t) throw notFound('Turnyras');
  return t;
}

export async function getMatch(id: string, viewer: Viewer) {
  const base = await loadMatch(id);
  const t = await loadTournamentOf(base);
  if (!(await canView(t, viewer))) throw notFound('Mačas');

  const m = await Match.findById(base._id)
    .populate('teamA teamB', 'name tag slug captain')
    .populate('winner', 'name tag slug')
    .populate('reports.reportedBy', 'username')
    .lean();
  if (!m) throw notFound('Mačas');

  await Match.updateOne({ _id: base._id }, { $inc: { 'counters.views': 1 } });
  publish({
    type: 'match.viewed',
    actorId: viewer.id,
    entityType: 'match',
    entityId: String(base._id),
    tournamentId: String(t._id),
    gameId: String(t.game),
  });

  const captainOf = (team: unknown) => String((team as { captain?: unknown } | null)?.captain ?? '') === viewer.id;
  const isCaptainA = captainOf(m.teamA);
  const isCaptainB = captainOf(m.teamB);
  return {
    ...m,
    tournament: { _id: t._id, name: t.name, slug: t.slug, status: t.status, commentPolicy: t.commentPolicy },
    viewer: {
      isStaff: isStaff(t, viewer),
      canReport: (isCaptainA || isCaptainB) && ['ready', 'disputed'].includes(m.status),
      side: isCaptainA ? 'A' : isCaptainB ? 'B' : null,
    },
  };
}

/** FR7: kapitonas praneša rezultatą. Sutampantys pranešimai – mačas patvirtinamas, nesutampantys – ginčas */
export async function reportResult(viewer: Viewer, matchId: string, scoreA: number, scoreB: number) {
  const outcome = await withLock(`match:${matchId}`, async () => {
    const m = await loadMatch(matchId);
    if (!['ready', 'disputed'].includes(m.status)) throw conflict('Šio mačo rezultato pranešti negalima');
    const t = await loadTournamentOf(m);
    if (t.status !== 'in_progress') throw conflict('Turnyras nevyksta');

    const [teamA, teamB] = await Promise.all([Team.findById(m.teamA).lean(), Team.findById(m.teamB).lean()]);
    let team: Types.ObjectId | null = null;
    if (teamA && String(teamA.captain) === viewer.id) team = teamA._id;
    else if (teamB && String(teamB.captain) === viewer.id) team = teamB._id;
    if (!team) throw forbidden('Rezultatą gali pranešti tik dalyvaujančių komandų kapitonai');
    if (!isValidSeriesScore(m.bestOf, scoreA, scoreB)) {
      throw badRequest(`Neteisingas rezultatas „Best of ${m.bestOf}“ serijai`);
    }

    const reports = m.reports
      .filter((r) => String(r.team) !== String(team))
      .map((r) => ({ team: r.team, scoreA: r.scoreA, scoreB: r.scoreB, reportedBy: r.reportedBy, reportedAt: r.reportedAt }));
    reports.push({ team, scoreA, scoreB, reportedBy: new Types.ObjectId(viewer.id), reportedAt: new Date() });
    m.set('reports', reports);

    publish({ type: 'match.reported', actorId: viewer.id, entityType: 'match', entityId: m.id, tournamentId: String(t._id), gameId: String(t.game) });

    if (reports.length === 2) {
      const [r1, r2] = reports;
      if (r1.scoreA === r2.scoreA && r1.scoreB === r2.scoreB) {
        await m.save();
        // Abu kapitonai sutaria – mačas užbaigiamas dar laikant užraktą
        return { kind: 'confirmed' as const, result: await finalizeMatch(matchId, scoreA, scoreB) };
      }
      const wasDisputed = m.status === 'disputed';
      m.status = 'disputed';
      await m.save();
      if (!wasDisputed) {
        await notify([t.organizer, ...t.moderators], {
          type: 'match_disputed',
          title: `Ginčas: ${t.name}, ${m.label}`,
          body: 'Kapitonų pranešti rezultatai nesutampa – reikia moderatoriaus sprendimo.',
          link: `/matches/${m.id}`,
        });
      }
      return { kind: 'disputed' as const, t, m };
    }
    await m.save();
    const otherCaptain = String(team) === String(teamA?._id) ? teamB?.captain : teamA?.captain;
    if (otherCaptain) {
      await notify([otherCaptain], {
        type: 'match_result',
        title: `Varžovai pranešė rezultatą ${scoreA}:${scoreB}`,
        body: 'Patvirtinkite rezultatą pranešdami tą patį.',
        link: `/matches/${m.id}`,
      });
    }
    return { kind: 'reported' as const };
  });

  if (outcome.kind === 'confirmed') return outcome.result;
  return Match.findById(matchId).populate('teamA teamB winner', 'name tag slug').lean();
}

/** Moderatorius ar organizatorius nustato galutinį rezultatą (pvz. sprendžiant ginčą) */
export async function resolveMatch(viewer: Viewer, matchId: string, scoreA: number, scoreB: number) {
  const m = await loadMatch(matchId);
  const t = await loadTournamentOf(m);
  if (!isStaff(t, viewer)) throw forbidden('Rezultatą nustatyti gali tik organizatorius arba moderatorius');
  if (!['ready', 'disputed'].includes(m.status)) throw conflict('Šio mačo rezultato nustatyti negalima');
  if (!isValidSeriesScore(m.bestOf, scoreA, scoreB)) throw badRequest(`Neteisingas rezultatas „Best of ${m.bestOf}“ serijai`);
  const res = await withLock(`match:${matchId}`, () => finalizeMatch(matchId, scoreA, scoreB, viewer.id));
  await ModerationLog.create({
    tournament: t._id,
    actor: viewer.id,
    action: 'resolve_match',
    targetType: 'match',
    targetId: m._id,
    details: `${m.label}: ${scoreA}:${scoreB}`,
  });
  return res;
}

async function rosterUsers(tournamentId: unknown, teamId: unknown, session: ClientSession) {
  const reg = await Registration.findOne({ tournament: tournamentId, team: teamId }).session(session).lean();
  return reg?.roster.map((r) => r.user) ?? [];
}

/**
 * Mačo užbaigimas vienoje transakcijoje:
 * rezultatas → komandų ir žaidėjų statistika → laimėtojas perkeliamas į kitą mačą → (finalas) turnyro užbaigimas.
 */
async function finalizeMatch(matchId: string, scoreA: number, scoreB: number, resolvedBy?: string) {
  const info = await withTransaction(async (session) => {
    const m = await Match.findById(matchId).session(session);
    if (!m) throw notFound('Mačas');
    if (m.status === 'completed') throw conflict('Mačas jau baigtas');
    const t = await Tournament.findById(m.tournament).session(session);
    if (!t) throw notFound('Turnyras');

    const winner = scoreA > scoreB ? m.teamA! : m.teamB!;
    const loser = scoreA > scoreB ? m.teamB! : m.teamA!;
    m.set({ scoreA, scoreB, winner, status: 'completed', completedAt: new Date() });
    if (resolvedBy) m.resolvedBy = new Types.ObjectId(resolvedBy);
    await m.save({ session });

    await Team.updateMany({ _id: { $in: [winner, loser] } }, { $inc: { 'stats.matchesPlayed': 1 } }, { session });
    await Team.updateOne({ _id: winner }, { $inc: { 'stats.matchesWon': 1 } }, { session });
    const [winnerUsers, loserUsers] = await Promise.all([
      rosterUsers(t._id, winner, session),
      rosterUsers(t._id, loser, session),
    ]);
    await User.updateMany({ _id: { $in: [...winnerUsers, ...loserUsers] } }, { $inc: { 'stats.matchesPlayed': 1 } }, { session });
    await User.updateMany({ _id: { $in: winnerUsers } }, { $inc: { 'stats.matchesWon': 1 } }, { session });

    let nextReady: { id: string; teams: Types.ObjectId[] } | null = null;
    let completed = false;
    if (m.nextMatch) {
      const next = await Match.findById(m.nextMatch).session(session);
      if (next) {
        if (m.nextSlot === 'A') next.teamA = winner;
        else next.teamB = winner;
        if (next.teamA && next.teamB) {
          next.status = 'ready';
          nextReady = { id: next.id, teams: [next.teamA, next.teamB] };
        }
        await next.save({ session });
      }
    } else {
      await completeTournament(t._id, winner, session);
      completed = true;
    }
    return { m, t, winner, loser, winnerUsers, loserUsers, nextReady, completed };
  });

  const { m, t, winner, loser, winnerUsers, loserUsers, nextReady, completed } = info;
  const teams = await Team.find({ _id: { $in: [winner, loser] } }).select('name').lean();
  const name = (id: unknown) => teams.find((x) => String(x._id) === String(id))?.name ?? '';

  await notify([...winnerUsers, ...loserUsers], {
    type: 'match_result',
    title: `${m.label}: ${name(m.teamA)} ${scoreA}:${scoreB} ${name(m.teamB)}`,
    link: `/matches/${m.id}`,
  });
  if (nextReady) {
    const regs = await Registration.find({ tournament: t._id, team: { $in: nextReady.teams } }).select('roster.user').lean();
    await notify(regs.flatMap((r) => r.roster.map((x) => x.user)), {
      type: 'match_ready',
      title: `Kitas mačas paruoštas – ${t.name}`,
      link: `/matches/${nextReady.id}`,
    });
  }
  publish({
    type: 'match.completed',
    actorId: resolvedBy,
    entityType: 'match',
    entityId: m.id,
    tournamentId: String(t._id),
    gameId: String(t.game),
    data: {
      winnerTeamId: String(winner),
      loserTeamId: String(loser),
      winnerUserIds: winnerUsers.map(String),
      loserUserIds: loserUsers.map(String),
    },
  });

  if (completed) {
    const regs = await Registration.find({ tournament: t._id, status: 'approved' }).select('roster.user').lean();
    await notifyFollowers(
      'tournament',
      t._id,
      {
        type: 'tournament_completed',
        title: `Turnyras „${t.name}“ baigėsi! Nugalėtojai – ${name(winner)}`,
        link: `/tournaments/${t.slug}`,
      },
      { alsoNotify: regs.flatMap((r) => r.roster.map((x) => x.user)) },
    );
    publish({
      type: 'tournament.completed',
      entityType: 'tournament',
      entityId: String(t._id),
      tournamentId: String(t._id),
      gameId: String(t.game),
      data: { winnerTeamId: String(winner), winnerUserIds: winnerUsers.map(String) },
    });
  }
  return Match.findById(m._id).populate('teamA teamB winner', 'name tag slug').lean();
}

/** Galutinės vietos pagal raundą, kuriame komanda pralaimėjo; statistikos atnaujinimas */
async function completeTournament(tournamentId: Types.ObjectId, winner: Types.ObjectId, session: ClientSession) {
  const matches = await Match.find({ tournament: tournamentId }).session(session).lean();
  const totalRounds = Math.max(...matches.map((x) => x.round));
  const places = new Map<string, number>([[String(winner), 1]]);
  for (const match of matches) {
    if (match.status !== 'completed' || match.isBye || !match.winner) continue;
    const lost = String(match.winner) === String(match.teamA) ? match.teamB : match.teamA;
    if (lost) places.set(String(lost), placementForLoss(match.round, totalRounds));
  }

  const regs = await Registration.find({ tournament: tournamentId, status: 'approved' }).session(session).lean();
  await Registration.bulkWrite(
    regs.map((r) => ({
      updateOne: { filter: { _id: r._id }, update: { $set: { placement: places.get(String(r.team)) ?? null } } },
    })),
    { session },
  );
  const standings = [...places.entries()]
    .map(([team, place]) => ({ team: new Types.ObjectId(team), place }))
    .sort((a, b) => a.place - b.place);
  await Tournament.updateOne(
    { _id: tournamentId },
    { $set: { status: 'completed', completedAt: new Date(), winner, standings } },
    { session },
  );

  const teamIds = regs.map((r) => r.team);
  await Team.updateMany({ _id: { $in: teamIds } }, { $inc: { 'stats.tournamentsPlayed': 1 } }, { session });
  await Team.updateOne({ _id: winner }, { $inc: { 'stats.tournamentsWon': 1 } }, { session });
  const allUsers = regs.flatMap((r) => r.roster.map((x) => x.user));
  const winnerUsers = regs.filter((r) => String(r.team) === String(winner)).flatMap((r) => r.roster.map((x) => x.user));
  await User.updateMany({ _id: { $in: allUsers } }, { $inc: { 'stats.tournamentsPlayed': 1 } }, { session });
  await User.updateMany({ _id: { $in: winnerUsers } }, { $inc: { 'stats.tournamentsWon': 1 } }, { session });
}

export async function listTeamMatches(teamId: string, limit = 20) {
  return Match.find({ $or: [{ teamA: teamId }, { teamB: teamId }], isBye: false })
    .populate('teamA teamB winner', 'name tag slug')
    .populate('tournament', 'name slug')
    .sort({ completedAt: -1, scheduledAt: -1 })
    .limit(limit)
    .lean();
}
