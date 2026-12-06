import { Types } from 'mongoose';
import { Registration } from '../models';

/** Prisijungęs vartotojas (arba svečias) teisių tikrinimui */
export interface Viewer {
  id?: string;
  role?: 'user' | 'admin';
}

interface TournamentLike {
  _id: unknown;
  organizer: unknown;
  moderators?: unknown[];
  visibility?: string;
  status?: string;
  inviteCode?: string | null;
  commentPolicy?: string;
}

const idOf = (v: unknown) => String((v as { _id?: unknown })?._id ?? v);

export const isAdmin = (viewer: Viewer) => viewer.role === 'admin';

export function isOrganizer(t: TournamentLike, viewer: Viewer) {
  return Boolean(viewer.id) && idOf(t.organizer) === viewer.id;
}

export function isModerator(t: TournamentLike, viewer: Viewer) {
  return Boolean(viewer.id) && (t.moderators ?? []).some((m) => idOf(m) === viewer.id);
}

/** Turnyro „personalas“: organizatorius, moderatoriai arba administratorius */
export function isStaff(t: TournamentLike, viewer: Viewer) {
  return isAdmin(viewer) || isOrganizer(t, viewer) || isModerator(t, viewer);
}

/** Ar vartotojas yra užregistruotos (laukiančios ar patvirtintos) komandos sudėtyje */
export async function isParticipant(tournamentId: unknown, userId?: string) {
  if (!userId) return false;
  return Boolean(
    await Registration.exists({
      tournament: idOf(tournamentId),
      status: { $in: ['pending', 'approved'] },
      'roster.user': new Types.ObjectId(userId),
    }),
  );
}

/** Privatų turnyrą mato personalas, dalyviai ir tie, kas turi kvietimo kodą */
export async function canView(t: TournamentLike, viewer: Viewer, code?: string) {
  // Juodraštį mato tik organizatorius, moderatoriai ir administratorius
  if (t.status === 'draft') return isStaff(t, viewer);
  if (t.visibility !== 'private') return true;
  if (isStaff(t, viewer)) return true;
  if (code && t.inviteCode && code === t.inviteCode) return true;
  return isParticipant(t._id, viewer.id);
}

/** FR8: organizatorius nustato, kas gali komentuoti – visi, tik dalyviai, niekas */
export async function canComment(t: TournamentLike, viewer: Viewer) {
  if (!viewer.id) return false;
  switch (t.commentPolicy) {
    case 'nobody':
      return false;
    case 'participants':
      return isStaff(t, viewer) || (await isParticipant(t._id, viewer.id));
    default:
      return true;
  }
}
