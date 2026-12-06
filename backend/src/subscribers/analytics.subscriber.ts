import { subscribe, type DomainEventType } from '../lib/events';
import { track } from '../services/analytics.service';

/**
 * Domeno įvykių → ClickHouse įvykių tipų atitikmenys.
 * Kaupiami visi vartotojų veiksmai, kurių reikia raportams (FR12).
 */
const MAP: Partial<Record<DomainEventType, string>> = {
  'user.registered': 'user_registered',
  'user.login': 'user_login',
  'user.logout': 'user_logout',
  'user.heartbeat': 'session_heartbeat',
  'user.viewed': 'profile_view',
  'page.viewed': 'page_view',
  'team.created': 'team_created',
  'team.viewed': 'team_view',
  'team.member_joined': 'team_joined',
  'tournament.created': 'tournament_created',
  'tournament.viewed': 'tournament_view',
  'tournament.completed': 'tournament_completed',
  'bracket.generated': 'tournament_started',
  'registration.created': 'team_registered',
  'match.viewed': 'match_view',
  'match.completed': 'match_completed',
  'comment.created': 'comment_created',
  'comments.expanded': 'comments_expanded',
  'follow.created': 'follow',
  'announcement.created': 'announcement_created',
  'search.performed': 'search',
  'export.downloaded': 'data_export',
};

export function registerAnalyticsSubscriber() {
  subscribe('analytics', async (e) => {
    const eventType = MAP[e.type];
    if (!eventType) return;
    const data = e.data ?? {};
    await track({
      event_time: e.at,
      event_type: eventType,
      user_id: e.actorId,
      entity_type: e.entityType,
      entity_id: e.entityId,
      tournament_id: e.tournamentId,
      game_id: e.gameId,
      duration_sec: typeof data.durationSec === 'number' ? data.durationSec : 0,
      query: typeof data.q === 'string' ? data.q : '',
      properties: data,
    });
  });
}
