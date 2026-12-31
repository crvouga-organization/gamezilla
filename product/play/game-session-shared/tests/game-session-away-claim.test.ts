import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { defineGame } from '@product/game-session-shared/game-definition';
import { gameSessionAwaySince } from '@product/game-session-shared/game-session-absence';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import {
  gameSessionAwayClaimAt,
  gameSessionRefusal,
} from '@product/game-session-shared/game-session-refusal';
import { reactGameSessionToSpaceEvent } from '@product/game-session-shared/game-session-space-events';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  SpaceAwayChanged,
  SpaceMembersRoomAttr,
} from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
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

function claimModule() {
  const definition = defineGame({
    rules,
    capabilities: { 'vs-human': {} },
    turnAutomation: { choose: () => null, perform: async () => {} },
  });
  return createSpaceModule(assertRoomModuleName('away-claim'), [definition], {
    now: () => 0,
    random: () => 0,
    authority: true,
  });
}

function claimRoom(current: GameSession) {
  const room = claimModule();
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
  function presence(away: Record<string, number>, ts: number) {
    const event = SpaceAwayChanged({ away });
    state = room.reduce(state, event);
    const result = reactGameSessionToSpaceEvent(
      state,
      {
        identity: 'alice',
        ts,
        commandId: String(ts),
        authority: true,
        random: () => 0,
      },
      event,
      createTurnGames([{ rules, capabilities: { 'vs-human': {} } }])
    );
    if (result?.ok) state = result.events.reduce(room.reduce, state);
  }
  return { availability, away, send, deadline, presence };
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

test.each([
  { first: 'empty space', resumed: 'service' },
  { first: 'empty space', resumed: 'player' },
  { first: 'outage', resumed: 'service' },
  { first: 'outage', resumed: 'player' },
])(
  'overlapping pauses count once when the $first starts first and the $resumed returns first',
  ({ first, resumed }) => {
    const room = claimRoom(game);
    room.presence({ bob: start }, start);
    const everyoneAway = (ts: number) =>
      room.presence({ bob: start, alice: ts }, ts);
    if (first === 'empty space') {
      everyoneAway(start + 10_000);
      room.availability(false, start + 20_000);
    } else {
      room.availability(false, start + 10_000);
      everyoneAway(start + 20_000);
    }
    if (resumed === 'service') {
      room.availability(true, start + 40_000);
      room.presence({ bob: start }, start + 55_000);
    } else {
      room.presence({ bob: start }, start + 40_000);
      room.availability(true, start + 55_000);
    }
    const due = start + 105_000;
    expect(room.deadline()).toBe(due);
    expect(room.send('claimWin', due - 1)).toMatchObject({
      ok: false,
      error: { reason: 'may still return' },
    });
    expect(room.send('claimWin', due).ok).toBe(true);
  }
);
