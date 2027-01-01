import { expect, test } from 'bun:test';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import type { RoomState } from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  matchPresence,
  notedPresence,
} from '@product/game-matchmaking-shared/match-presence';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import {
  FIRST_MOVE_MS,
  settleMultiplayerClock,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { SeatControlChanged } from '@product/game-matchmaking-shared/simulation-execution';
import { countingRules } from './counting-rules';

const NOW_MS = Date.parse('2026-12-30T00:00:00.000Z');
const RULES = createTurnGames([
  {
    rules: countingRules('counting'),
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counting/',
        notice: {
          side: (s) => s,
          ending: () => undefined,
          timeoutDraw: () => 'flag',
        },
      },
      history: { record: () => '' },
    },
  },
]);

const ONGOING: MultiplayerGame = {
  id: 'game-connect',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'counting:0',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: 'counting/5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: NOW_MS,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  rematch_of: null,
  white_rating: '1500?',
  black_rating: '1500?',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

function assertMalloryCommandsRefused(state: RoomState): void {
  for (const payload of [
    SubmitMatchMove({ gameId: ONGOING.id, revision: 0, uci: 'step' }),
    MultiplayerGameChanged({ ...ONGOING, black_id: 'mallory' }),
    SeatControlChanged({
      ownerId: 'alice',
      clientId: 'evil-tab',
      tokenHash: 'a'.repeat(64),
      epoch: 99,
    }),
  ]) {
    expect(
      matchRoomModule.decide(
        state,
        { id: 'hijack', ts: NOW_MS, payload },
        'mallory'
      ).ok
    ).toBe(false);
  }
}

test('unauthorized third party cannot join, move, hijack, or alter pairing presence', () => {
  const state: RoomState = { [MATCH_GAME_KEY]: ONGOING };
  assertMalloryCommandsRefused(state);
  const forgedPresence = matchRoomModule.connections.presenceCommand?.(
    state,
    ['alice', 'bob', 'mallory'],
    [],
    [],
    { departed: ['mallory'], connectedAt: { mallory: 1 } }
  );
  expect(forgedPresence).toBeNull();
  expect(
    notedPresence(
      {},
      {
        present: ['alice', 'mallory'],
        people: ['alice', 'bob'],
        nowMs: NOW_MS,
        counted: true,
        departed: ['mallory'],
        connectedAt: { alice: NOW_MS, mallory: 1 },
      }
    )
  ).toBeNull();
  expect(matchRoomGame(state)).toEqual(ONGOING);
});

test('duplicate connect and simultaneous arrival stay ephemeral and idempotent', () => {
  const opening: RoomState = { [MATCH_GAME_KEY]: ONGOING };
  expect(
    matchRoomModule.connections.presenceCommand?.(
      opening,
      ['alice', 'bob', 'alice'],
      [],
      [],
      { departed: [], connectedAt: { alice: NOW_MS, bob: NOW_MS } }
    )
  ).toBeNull();
  const active: RoomState = { [MATCH_GAME_KEY]: { ...ONGOING, revision: 2 } };
  const dupPayload = matchRoomModule.connections.presenceCommand?.(
    active,
    ['alice', 'alice'],
    [],
    [],
    { departed: ['bob'], connectedAt: { alice: NOW_MS } }
  );
  expect(dupPayload).not.toBeNull();
  if (dupPayload === null || dupPayload === undefined) return;
  const first = matchRoomModule.decide(
    active,
    { id: 'dup-1', ts: NOW_MS + 1_000, payload: dupPayload },
    ROOM_PRESENCE_IDENTITY
  );
  expect(first.ok).toBe(true);
  const afterFirst = first.ok
    ? first.events.reduce((s, e) => matchRoomModule.reduce(s, e), active)
    : active;
  expect(matchPresence(afterFirst)).toEqual({
    alice: { here: true, since: NOW_MS },
    bob: { here: false, since: NOW_MS + 1_000 },
  });
  expect(
    matchRoomModule.decide(
      afterFirst,
      { id: 'dup-2', ts: NOW_MS + 5_000, payload: dupPayload },
      ROOM_PRESENCE_IDENTITY
    )
  ).toEqual({ ok: true, events: [] });
});

test('no-show timeout aborts cleanly with no rating penalty before both players move', () => {
  expect(
    settleMultiplayerClock(ONGOING, NOW_MS + FIRST_MOVE_MS - 1, RULES).outcome
  ).toBe('ongoing');
  const aborted = settleMultiplayerClock(
    ONGOING,
    NOW_MS + FIRST_MOVE_MS,
    RULES
  );
  expect(aborted.outcome).toBe('aborted');
  expect(aborted.reason).toBe('first move missed');
  expect(aborted.turn).toBe('');
  expect(aborted.white_rating_diff).toBeNull();
  expect(aborted.black_rating_diff).toBeNull();
});
