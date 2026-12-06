import { subscribe } from '../lib/events';
import { invalidateTags } from '../lib/cache';
import { addMatchWin, addTournamentWin } from '../services/leaderboard.service';

/**
 * Reaguoja į domeno įvykius: išvalo pasenusį cache ir atnaujina lyderių lenteles.
 */
export function registerCacheSubscriber() {
  subscribe('cache', async (e) => {
    const tags = new Set<string>();

    if (e.tournamentId) tags.add(`tournament:${e.tournamentId}`);
    if (e.type.startsWith('tournament.') || e.type.startsWith('registration.') || e.type === 'bracket.generated') {
      if (e.entityType === 'tournament' && e.entityId) tags.add(`tournament:${e.entityId}`);
      tags.add('tournaments:list');
      tags.add('stats');
    }
    if (e.type === 'match.completed' || e.type === 'match.reported') {
      tags.add('tournaments:list');
      tags.add('stats');
    }
    if (e.type.startsWith('game.')) tags.add('games');
    if (['team.created', 'team.deleted', 'user.registered', 'comment.created', 'comment.deleted'].includes(e.type)) {
      tags.add('stats');
    }

    // Lyderių lentelės (Redis ZSET) atnaujinamos inkrementiškai
    if (e.type === 'match.completed' && e.gameId && e.data) {
      await addMatchWin(e.gameId, String(e.data.winnerTeamId), (e.data.winnerUserIds as string[]) ?? []);
      tags.add(`leaderboard:${e.gameId}`);
    }
    if (e.type === 'tournament.completed' && e.gameId && e.data) {
      await addTournamentWin(e.gameId, String(e.data.winnerTeamId), (e.data.winnerUserIds as string[]) ?? []);
      tags.add(`leaderboard:${e.gameId}`);
    }

    if (tags.size) await invalidateTags(...tags);
  });
}
