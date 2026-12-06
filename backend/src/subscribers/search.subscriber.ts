import { subscribe, type DomainEvent } from '../lib/events';
import { Team } from '../models';
import { syncDocument } from '../services/search.service';

/**
 * Elasticsearch sinchronizacija: po kiekvieno pakeitimo MongoDB atnaujinamas atitinkamas paieškos dokumentas.
 */
export function registerSearchSubscriber() {
  subscribe('search', async (e: DomainEvent) => {
    switch (e.type) {
      case 'tournament.created':
      case 'tournament.updated':
      case 'tournament.status_changed':
      case 'tournament.completed':
      case 'tournament.deleted':
      case 'bracket.generated':
        if (e.entityId) await syncDocument('tournaments', e.entityId);
        break;

      case 'registration.created':
      case 'registration.reviewed':
      case 'registration.withdrawn':
      case 'follow.created':
      case 'follow.deleted':
        if (e.tournamentId) await syncDocument('tournaments', e.tournamentId);
        break;

      case 'team.created':
      case 'team.updated':
      case 'team.member_joined':
      case 'team.member_left':
      case 'team.deleted': {
        if (!e.entityId) break;
        await syncDocument('teams', e.entityId);
        // Žaidėjų dokumentuose saugomi jų komandų pavadinimai
        const team = await Team.findById(e.entityId).select('members.user').lean();
        const users = team?.members.map((m) => String(m.user)) ?? [];
        if (e.actorId && !users.includes(e.actorId)) users.push(e.actorId);
        await Promise.all(users.map((u) => syncDocument('players', u)));
        break;
      }

      case 'match.completed':
        // Pasikeičia komandų ir žaidėjų statistika
        if (e.data) {
          for (const teamId of [e.data.winnerTeamId, e.data.loserTeamId]) {
            if (teamId) await syncDocument('teams', String(teamId));
          }
          const users = [...((e.data.winnerUserIds as string[]) ?? []), ...((e.data.loserUserIds as string[]) ?? [])];
          await Promise.all(users.map((u) => syncDocument('players', u)));
        }
        break;

      case 'user.registered':
      case 'user.updated':
        if (e.entityId) await syncDocument('players', e.entityId);
        break;

      default:
        break;
    }
  });
}

