import { Comment, Match, Team, Tournament, User } from '../models';
import { cached } from '../lib/cache';

/** Platformos suvestinė pradiniam puslapiui – kelios count užklausos, todėl saugoma cache */
export function overview() {
  return cached('stats:overview', 120, ['stats'], async () => {
    const [users, teams, tournaments, live, upcoming, matchesPlayed, comments] = await Promise.all([
      User.estimatedDocumentCount(),
      Team.estimatedDocumentCount(),
      Tournament.countDocuments({ visibility: 'public', status: { $ne: 'draft' } }),
      Tournament.countDocuments({ visibility: 'public', status: 'in_progress' }),
      Tournament.countDocuments({ visibility: 'public', status: 'registration_open' }),
      Match.countDocuments({ status: 'completed', isBye: false }),
      Comment.countDocuments({ isDeleted: false }),
    ]);
    return { users, teams, tournaments, liveTournaments: live, openRegistrations: upcoming, matchesPlayed, comments, generatedAt: new Date() };
  });
}
