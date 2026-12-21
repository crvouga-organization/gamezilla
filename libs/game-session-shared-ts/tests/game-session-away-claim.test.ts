import { expect, test } from 'bun:test';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { gameSessionAwaySince } from '@libs/game-session-shared-ts/game-session-absence';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import {
  gameSessionAwayClaimAt,
  gameSessionRefusal,
} from '@libs/game-session-shared-ts/game-session-refusal';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { rules } from './reference-game';

const start = 70_000;
const game: GameSession = {
  ...newGameSession({ id: 'pair', creator: 'alice', position: 'race:0' }),
  black: { kind: 'person', person: 'bob' },
  ready: ['white', 'black'],
  status: 'active',
  startedAt: start,
  turnStartedAt: start,
};

function claim(
  now: number,
  since: number | null,
  current = game,
  actor = 'alice'
) {
  return gameSessionRefusal(
    current,
    { operation: 'claimWin', gameId: current.id, revision: current.revision },
    actor,
    {
      members: ['alice', 'bob', 'carol'],
      restricted: () => false,
      awaySince: (person) => (person === 'bob' ? since : null),
      now,
    }
  );
}

test('a ready opponent already away for 65 seconds gets a full minute after kickoff', () => {
  const since = start - 65_000;
  expect(claim(start + 1, since)).toBe('may still return');
  expect(claim(start + 59_999, since)).toBe('may still return');
  expect(claim(start + 60_000, since)).toBe('');
});

test('a later departure starts its own minute, independent of turns', () => {
  const since = start + 10_000;
  const next = { ...game, turnStartedAt: since + 5_000 };
  expect(claim(since + 59_999, since, next)).toBe('may still return');
  expect(claim(since + 60_000, since, next)).toBe('');
  expect(claim(since + 60_000, null, next)).toBe('may still return');
});

test('a legacy game without a start time counts from the departure', () => {
  const legacy = { ...game, startedAt: null, turnStartedAt: 10_000 };
  expect(claim(59_999, 0, legacy)).toBe('may still return');
  expect(claim(60_000, 0, legacy)).toBe('');
});

function claimRoom(current: GameSession) {
  const definition = defineGame({
    rules,
    capabilities: { 'vs-human': {} },
    turnAutomation: {
      choose: () => null,
      perform: () => Promise.resolve(),
    },
  });
  const room = createSpaceModule(
    assertRoomModuleName('away-claim'),
    [definition],
    { now: () => 0, random: () => 0, authority: true }
  );
  let state = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats({
      alice: { joinedAt: '2026-01-01' },
      bob: { joinedAt: '2026-01-01' },
    }),
    ...GameSessionsAttr({ current, history: [] }),
  };
  function availability(available: boolean, at: number) {
    const change = present(
      room.connections.availabilityChange?.(state, available, at),
      'availability change'
    );
    state = change.events.reduce(room.reduce, state);
  }
  function away(since: number) {
    state = { ...state, ...SpaceMembersRoomAttr.away({ bob: since }) };
  }
  function send(operation: 'start' | 'claimWin', ts: number) {
    const payload = ChangeGameSession({
      operation,
      gameId: current.id,
      revision: current.revision,
    });
    const result = room.decide(state, { id: String(ts), ts, payload }, 'alice');
    if (result.ok) state = result.events.reduce(room.reduce, state);
    return result;
  }
  function deadline() {
    const resumed = present(
      GameSessionsAttr.from(state).current,
      'resumed game'
    );
    return gameSessionAwayClaimAt(resumed, 'white', (person) =>
      gameSessionAwaySince(state, person)
    );
  }
  return { availability, away, send, deadline };
}

test.each([
  { startedAt: start, away: start - 65_000, due: start + 100_000 },
  { startedAt: start, away: start + 20_000, due: start + 110_000 },
  { startedAt: null, away: start - 5_000, due: start + 95_000 },
])(
  'the displayed and enforced claim deadline is $due after an outage',
  ({ startedAt, away, due }) => {
    const room = claimRoom({ ...game, startedAt });
    if (away <= start) room.away(away);
    room.availability(false, start + 10_000);
    if (away > start) room.away(away);
    room.availability(true, start + 50_000);
    expect(room.deadline()).toBe(due);
    expect(room.send('claimWin', due - 1)).toMatchObject({
      ok: false,
      error: { reason: 'may still return' },
    });
    expect(room.send('claimWin', due).ok).toBe(true);
  }
);

test('outages during setup do not extend the minute after kickoff', () => {
  const room = claimRoom({
    ...game,
    status: 'configuring',
    startedAt: null,
    turnStartedAt: null,
  });
  room.away(start - 65_000);
  room.availability(false, start - 50_000);
  room.availability(true, start - 10_000);
  expect(room.send('start', start).ok).toBe(true);
  expect(room.deadline()).toBe(start + 60_000);
  room.availability(false, start + 10_000);
  room.availability(true, start + 20_000);
  expect(room.deadline()).toBe(start + 70_000);
});

test('claims still require a participant with an absent opponent in an active two-seat game', () => {
  const now = start + 60_000;
  expect(claim(now, start, game, 'carol')).toBe('not a participant');
  expect(claim(now, start, game, 'bob')).toBe('may still return');
  expect(claim(now, start, { ...game, status: 'completed' })).toBe('finished');
  expect(claim(now, start, { ...game, sides: ['white', 'black', 'red'] })).toBe(
    'may still return'
  );
});
