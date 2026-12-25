import { expect } from 'bun:test';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { HandleResult } from '@pkgs/room-root-shared-ts/types';
import {
  gameSessionEventReducer,
  gameSessionInitialAttrs,
} from '../src/game-session-router';
import {
  ChangeTournament,
  TournamentChanged,
  type TournamentRequest,
  TournamentsAttr,
} from '../src/space-tournament';
import { fourSeatRoom, PEOPLE } from './four-seat-room';

export const create = { operation: 'create', game: 'four-seat-race' } as const;

function changes(result: HandleResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.events.filter(TournamentChanged.is);
}

export function tournamentChange(result: HandleResult) {
  const events = changes(result);
  expect(events).toHaveLength(1);
  return present(events[0], 'tournament change');
}

export function tournamentRoom(room = fourSeatRoom()) {
  let replay = gameSessionInitialAttrs();
  function change(actor: string, request: TournamentRequest, at = 0) {
    const event = tournamentChange(
      room.deliver(actor, ChangeTournament(request), at)
    );
    replay = gameSessionEventReducer.dispatch(
      replay,
      undefined,
      event,
      (s) => s
    );
    return event.payload;
  }
  function refused(actor: string, request: TournamentRequest, at = 0) {
    expect(room.deliver(actor, ChangeTournament(request), at).ok).toBe(false);
  }
  function register(
    request: Extract<TournamentRequest, { operation: 'create' }> = create
  ) {
    let entry = change('alice', request);
    for (const person of PEOPLE.slice(1))
      entry = change(person, { operation: 'join', id: entry.id });
    return entry;
  }
  function depart(actor: string, memberId: string, at = 0) {
    const command = ApplySpaceMembership({ memberId, change: 'left' });
    return changes(room.deliver(actor, command, at)).map((e) => e.payload);
  }
  return {
    room,
    change,
    refused,
    register,
    depart,
    tournaments: () => TournamentsAttr.from(replay),
  };
}
