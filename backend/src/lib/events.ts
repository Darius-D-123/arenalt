import { logger } from './logger';

/**
 * Vidinė domeno įvykių magistralė.
 * Servisai po pakeitimų paskelbia įvykį (publish), o prenumeratoriai (cache, paieška, analitika)
 * į jį reaguoja asinchroniškai. Taip verslo logika nežino apie paiešką ar analitiką.
 */
export type DomainEventType =
  | 'user.registered'
  | 'user.login'
  | 'user.logout'
  | 'user.updated'
  | 'user.heartbeat'
  | 'user.viewed'
  | 'page.viewed'
  | 'game.created'
  | 'game.updated'
  | 'team.created'
  | 'team.updated'
  | 'team.deleted'
  | 'team.viewed'
  | 'team.member_joined'
  | 'team.member_left'
  | 'invitation.created'
  | 'invitation.responded'
  | 'tournament.created'
  | 'tournament.updated'
  | 'tournament.deleted'
  | 'tournament.viewed'
  | 'tournament.status_changed'
  | 'tournament.completed'
  | 'registration.created'
  | 'registration.reviewed'
  | 'registration.withdrawn'
  | 'bracket.generated'
  | 'match.viewed'
  | 'match.reported'
  | 'match.completed'
  | 'comment.created'
  | 'comment.deleted'
  | 'comments.expanded'
  | 'follow.created'
  | 'follow.deleted'
  | 'announcement.created'
  | 'search.performed'
  | 'export.downloaded';

export interface DomainEvent {
  type: DomainEventType;
  /** Kas atliko veiksmą (vartotojo ID), jei žinoma */
  actorId?: string;
  /** Su kuo susijęs įvykis */
  entityType?: 'page' | 'user' | 'game' | 'team' | 'invitation' | 'tournament' | 'registration' | 'match' | 'comment' | 'follow' | 'announcement' | 'search' | 'export';
  entityId?: string;
  gameId?: string;
  tournamentId?: string;
  /** Papildomi duomenys (pvz. paieškos frazė, sesijos trukmė) */
  data?: Record<string, unknown>;
  at: Date;
}

type Handler = (event: DomainEvent) => void | Promise<void>;

const handlers: { name: string; fn: Handler }[] = [];

export function subscribe(name: string, fn: Handler) {
  handlers.push({ name, fn });
}

export function publish(event: Omit<DomainEvent, 'at'> & { at?: Date }) {
  const full: DomainEvent = { ...event, at: event.at ?? new Date() };
  for (const h of handlers) {
    // Prenumeratoriai vykdomi po atsakymo – klaida viename neturi įtakos kitiems ir vartotojui
    setImmediate(async () => {
      try {
        await h.fn(full);
      } catch (err) {
        logger.error(`Įvykio „${full.type}“ prenumeratorius „${h.name}“ nepavyko`, err);
      }
    });
  }
}

/** Testams ir seed skriptui: laikinai išjungti prenumeratorius */
export function clearSubscribers() {
  handlers.length = 0;
}
