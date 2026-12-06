import archiver from 'archiver';
import type { Response } from 'express';
import {
  Comment,
  Follow,
  Match,
  Notification,
  Registration,
  Team,
  TeamInvitation,
  Tournament,
  User,
} from '../models';
import { notFound } from '../lib/errors';
import { publish } from '../lib/events';

/**
 * FR13: vartotojo duomenų archyvas (ZIP).
 * Duomenys surenkami iš MongoDB ir srautu (stream) rašomi į atsakymą – failas nekaupiamas serveryje.
 */
export async function collectUserData(userId: string) {
  const user = await User.findById(userId).populate('gameAccounts.game', 'name slug').lean();
  if (!user) throw notFound('Vartotojas');

  const [teams, invitations, organized, registrations, comments, follows, notifications] = await Promise.all([
    Team.find({ 'members.user': userId }).populate('game', 'name slug').lean(),
    TeamInvitation.find({ $or: [{ user: userId }, { createdBy: userId }] })
      .populate('team', 'name tag slug')
      .sort({ createdAt: -1 })
      .lean(),
    Tournament.find({ $or: [{ organizer: userId }, { moderators: userId }] })
      .populate('game', 'name slug')
      .sort({ createdAt: -1 })
      .lean({ virtuals: true }),
    Registration.find({ 'roster.user': userId })
      .populate('tournament', 'name slug status startsAt')
      .populate('team', 'name tag slug')
      .sort({ createdAt: -1 })
      .lean(),
    Comment.find({ author: userId }).populate('tournament', 'name slug').sort({ createdAt: -1 }).lean(),
    Follow.find({ user: userId }).sort({ createdAt: -1 }).lean(),
    Notification.find({ user: userId }).sort({ createdAt: -1 }).lean(),
  ]);

  // Mačai, kuriuose žaidė vartotojo komanda turnyruose, kuriuose jis buvo sudėtyje
  const matchFilters = registrations.map((r) => ({
    tournament: (r.tournament as unknown as { _id: unknown })?._id,
    $or: [{ teamA: (r.team as unknown as { _id: unknown })?._id }, { teamB: (r.team as unknown as { _id: unknown })?._id }],
    isBye: false,
  }));
  const matches = matchFilters.length
    ? await Match.find({ $or: matchFilters })
        .select('-reports')
        .populate('teamA teamB winner', 'name tag')
        .populate('tournament', 'name slug')
        .sort({ completedAt: -1 })
        .lean()
    : [];

  const { ...profile } = user as Record<string, unknown>;
  delete profile.passwordHash;

  return {
    profile,
    teams: teams.map((t) => ({
      ...t,
      myRole: t.members.find((m) => String(m.user) === userId)?.role,
    })),
    invitations,
    tournaments: organized.map((t) => ({ ...t, myRole: String(t.organizer) === userId ? 'organizer' : 'moderator' })),
    registrations,
    matches,
    comments,
    follows,
    notifications,
  };
}

export async function streamExport(userId: string, res: Response) {
  const data = await collectUserData(userId);
  const username = String((data.profile as { username?: string }).username ?? 'user');
  const date = new Date().toISOString().slice(0, 10);

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="arenalt-${username}-${date}.zip"`);

  const zip = archiver('zip', { zlib: { level: 9 } });
  zip.pipe(res);

  const counts: Record<string, number> = {};
  for (const [name, value] of Object.entries(data)) {
    zip.append(JSON.stringify(value, null, 2), { name: `${name}.json` });
    counts[name] = Array.isArray(value) ? value.length : 1;
  }
  zip.append(
    [
      `ArenaLT duomenų archyvas – ${username}`,
      `Sukurta: ${new Date().toISOString()}`,
      '',
      'Failai:',
      `  profile.json        – profilis ir žaidimų paskyros`,
      `  teams.json          – komandos, kurioms priklausote (${counts.teams})`,
      `  invitations.json    – kvietimai ir prašymai (${counts.invitations})`,
      `  tournaments.json    – organizuoti / moderuoti turnyrai (${counts.tournaments})`,
      `  registrations.json  – registracijos į turnyrus (${counts.registrations})`,
      `  matches.json        – sužaisti mačai (${counts.matches})`,
      `  comments.json       – parašyti komentarai (${counts.comments})`,
      `  follows.json        – sekimai (${counts.follows})`,
      `  notifications.json  – pranešimai (${counts.notifications})`,
    ].join('\n'),
    { name: 'README.txt' },
  );
  await zip.finalize();

  publish({ type: 'export.downloaded', actorId: userId, entityType: 'export', entityId: userId, data: counts });
}
