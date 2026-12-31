import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import {
  ROOM_ERROR_TYPE,
  type RoomPresenceDetails,
  type RoomState,
} from '@platform/room-shared/types';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  awayClaimAtMs,
  claimWin,
  MATCH_AWAY_CLAIM_MS,
  type MatchPresence,
  matchPresence,
  notedPresence,
  opponentAwaySince,
} from '@product/game-matchmaking-shared/match-presence';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';

const LEFT_AT = 100_000;

const GAME: MultiplayerGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'position',
  pgn: '',
  revision: 2,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  time_control: '10+0',
  white_ms: 600_000,
  black_ms: 600_000,
  clock_at_ms: 50_000,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

const BOB_LEFT: MatchPresence = {
  alice: { here: true, since: 10_000 },
  bob: { here: false, since: LEFT_AT },
};

describe('claiming the win of a matched game', () => {
  test('is refused until the opponent has been away for a whole minute', () => {
    const claim = (nowMs: number) =>
      claimWin(GAME, 'alice', { presence: BOB_LEFT, nowMs });
    expect(() => claim(LEFT_AT + MATCH_AWAY_CLAIM_MS - 1)).toThrow(
      'Your opponent may still return.'
    );
    expect(claim(LEFT_AT + MATCH_AWAY_CLAIM_MS)).toMatchObject({
      outcome: 'white',
      reason: 'opponent stayed away',
    });
  });

  test('is never offered against a person who is there and thinking', () => {
    const presence = { ...BOB_LEFT, bob: { here: true, since: 10_000 } };
    expect(awayClaimAtMs(GAME, 'alice', presence)).toBeNull();
    expect(() =>
      claimWin(GAME, 'alice', { presence, nowMs: Number.MAX_SAFE_INTEGER })
    ).toThrow('Your opponent may still return.');
  });

  test('is never offered against a person not known to have connected', () => {
    const presence = { alice: { here: true, since: 10_000 } };
    expect(awayClaimAtMs(GAME, 'alice', presence)).toBeNull();
    expect(awayClaimAtMs(GAME, 'alice', {})).toBeNull();
  });

  test('starts the minute over when the claimant comes back too', () => {
    const backAt = LEFT_AT + 5 * MATCH_AWAY_CLAIM_MS;
    const presence = { ...BOB_LEFT, alice: { here: true, since: backAt } };
    expect(awayClaimAtMs(GAME, 'alice', presence)).toBe(
      backAt + MATCH_AWAY_CLAIM_MS
    );
    const bothGone = { ...BOB_LEFT, alice: { here: false, since: LEFT_AT } };
    expect(awayClaimAtMs(GAME, 'alice', bothGone)).toBeNull();
  });

  test('starts the minute over when the opponent moved after leaving', () => {
    const movedAt = LEFT_AT + 30_000;
    const moved = { ...GAME, turn: 'alice', clock_at_ms: movedAt };
    expect(awayClaimAtMs(moved, 'alice', BOB_LEFT)).toBe(
      movedAt + MATCH_AWAY_CLAIM_MS
    );
  });

  test.each<[string, Partial<MultiplayerGame>]>([
    ['with days per move', { time_control: '1d' }],
    ['that has not got going', { revision: 1 }],
    ['that is paused', { paused_at_ms: LEFT_AT }],
    ['with more than two sides', { red_id: 'carol', blue_id: 'dave' }],
    ['without turns', { turn: '' }],
    ['that is over', { outcome: 'draw' }],
  ])('is not offered in a game %s', (_name, change) => {
    expect(opponentAwaySince({ ...GAME, ...change }, 'alice', BOB_LEFT)).toBe(
      null
    );
  });

  test('is not offered to somebody who only watches', () => {
    const presence = { ...BOB_LEFT, carol: { here: true, since: 10_000 } };
    expect(awayClaimAtMs(GAME, 'carol', presence)).toBeNull();
  });
});

const ROOM_GAME: MatchRoomGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'position',
  pgn: '',
  revision: 2,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  paused_at_ms: null,
};

async function accept(
  state: RoomState,
  command: Parameters<typeof matchRoomModule.decide>[1],
  identity: string
): Promise<RoomState> {
  const result = await matchRoomModule.decide(state, command, identity);
  if (!result.ok) throw new Error('the room refused the command');
  return result.events.reduce(
    (current, event) => matchRoomModule.reduce(current, event),
    state
  );
}

async function connectedNow(
  state: RoomState,
  people: readonly string[],
  ts: number,
  details?: RoomPresenceDetails
): Promise<RoomState> {
  const payload = matchRoomModule.connections.presenceCommand?.(
    state,
    people,
    [],
    [],
    details
  );
  return payload === null || payload === undefined
    ? state
    : accept(
        state,
        { id: `presence-${ts}`, ts, payload },
        ROOM_PRESENCE_IDENTITY
      );
}

const holding = (game: MatchRoomGame): Promise<RoomState> =>
  accept(
    {},
    { id: 'seed', ts: 0, payload: MultiplayerGameChanged(game) },
    ROOM_SERVICE_IDENTITY
  );

describe('who a match room says is there', () => {
  test('keeps when each player came and went, and forgets who only watches', async () => {
    let state = await holding(ROOM_GAME);
    const joined = await connectedNow(state, ['alice', 'bob', 'carol'], 1_000, {
      departed: [],
      connectedAt: { alice: 1_000, bob: 1_000 },
    });
    expect(joined).toBe(state);
    expect(matchPresence(joined)).toEqual({});
    state = await connectedNow(joined, ['alice', 'carol'], 2_000, {
      departed: ['bob'],
      connectedAt: { alice: 1_000 },
    });
    state = await connectedNow(state, ['alice'], 3_000, {
      departed: [],
      connectedAt: { alice: 1_000 },
    });
    expect(matchPresence(state)).toEqual({
      alice: { here: true, since: 1_000 },
      bob: { here: false, since: 2_000 },
    });
    state = await connectedNow(state, ['alice', 'bob'], 4_000, {
      departed: [],
      connectedAt: { alice: 1_000, bob: 4_000 },
    });
    expect(matchPresence(state)['bob']).toEqual({ here: true, since: 4_000 });
  });

  test('knows its people only once it knows its game, and notes nobody before', async () => {
    const { knowsItsPeople, presenceCommand } = matchRoomModule.connections;
    expect(knowsItsPeople?.({})).toBe(false);
    expect(
      presenceCommand?.({}, ['alice'], [], [], {
        departed: ['bob'],
        connectedAt: { alice: 1_000 },
      })
    ).toBeNull();
    const state = await holding(ROOM_GAME);
    expect(knowsItsPeople?.(state)).toBe(true);
    const opening = await holding({ ...ROOM_GAME, revision: 1 });
    expect(presenceCommand?.(opening, ['alice'], [], [])).toBeNull();
    expect(presenceCommand?.(state, [], [], [])).toBeNull();
    expect(presenceCommand?.(state, ['alice'], [], [])).not.toBeNull();
    expect(
      presenceCommand?.(state, ['alice'], [], [], {
        departed: ['bob'],
        connectedAt: { alice: 1_000 },
      })
    ).not.toBeNull();
  });
});

describe('who a match room trusts and ignores', () => {
  test('takes nobody’s word for it but its own', async () => {
    const state = await holding(ROOM_GAME);
    const forged = present(
      matchRoomModule.connections.presenceCommand?.(state, ['alice'], [], [], {
        departed: ['bob'],
        connectedAt: { alice: 1_000 },
      }),
      'a presence command'
    );
    const result = await matchRoomModule.decide(
      state,
      { id: 'forged', ts: 1_000, payload: forged },
      'alice'
    );
    expect(result).toEqual({
      ok: false,
      error: {
        type: ROOM_ERROR_TYPE.invalidCommand,
        reason: 'only accepted multiplayer mutations change the match',
      },
    });
  });

  test.each([
    ['a daily game', { ...ROOM_GAME, time_control: '1d' }],
    ['a finished game', { ...ROOM_GAME, outcome: 'white' as const }],
  ])('writes nothing down for %s', async (_name, game) => {
    const state = await holding(game);
    expect(
      await connectedNow(state, ['alice'], 1_000, {
        departed: ['bob'],
        connectedAt: { alice: 1_000 },
      })
    ).toBe(state);
  });
});

describe('a match room somebody only watches', () => {
  // regression: match-room-failed-when-somebody-watched
  test('has nothing to write down when they come or go', async () => {
    const watched = ['alice', 'bob', 'carol'];
    const fresh = await holding(ROOM_GAME);
    const away = await connectedNow(fresh, ['alice', 'carol'], 1_000, {
      departed: ['bob'],
      connectedAt: { alice: 1_000 },
    });
    const playing = await connectedNow(away, ['alice', 'bob'], 2_000, {
      departed: [],
      connectedAt: { alice: 1_000, bob: 2_000 },
    });
    const { presenceCommand } = matchRoomModule.connections;
    expect(presenceCommand?.(playing, watched, [], [])).toBeNull();
    expect(presenceCommand?.(fresh, watched, [], [])).toBeNull();
    const payload = present(
      presenceCommand?.(away, watched, [], [], {
        departed: [],
        connectedAt: { alice: 1_000, bob: 2_000 },
      }),
      'a presence command'
    );
    expect(
      await matchRoomModule.decide(
        playing,
        { id: 'late', ts: 3_000, payload },
        ROOM_PRESENCE_IDENTITY
      )
    ).toEqual({ ok: true, events: [] });
  });
});

test('enforces exact awayClaimAtMs after pre-hibernation join and post-hibernation disconnect', () => {
  const t1 = 10_000;
  const t3 = 80_000;
  const presence = present(
    notedPresence(
      {},
      {
        present: ['alice'],
        people: ['alice', 'bob'],
        nowMs: t3,
        departed: ['bob'],
        connectedAt: { alice: t1 },
      }
    ),
    'departure presence'
  );
  expect(presence).toEqual({
    alice: { here: true, since: t1 },
    bob: { here: false, since: t3 },
  });
  expect(awayClaimAtMs(GAME, 'alice', presence)).toBe(t3 + MATCH_AWAY_CLAIM_MS);
  expect(() =>
    claimWin(GAME, 'alice', { presence, nowMs: t3 + MATCH_AWAY_CLAIM_MS - 1 })
  ).toThrow('Your opponent may still return.');
  expect(
    claimWin(GAME, 'alice', { presence, nowMs: t3 + MATCH_AWAY_CLAIM_MS })
  ).toMatchObject({ outcome: 'white', reason: 'opponent stayed away' });
});

test('prevents late-join snipe after last-socket disconnect', () => {
  const t2 = 100_000;
  const afterLeave = present(
    notedPresence(
      {},
      {
        present: [],
        people: ['alice', 'bob'],
        nowMs: t2,
        departed: ['bob'],
        connectedAt: {},
      }
    ),
    'last socket leave'
  );
  expect(afterLeave).toEqual({ bob: { here: false, since: t2 } });

  const joinAt = t2 + 70_000;
  const afterJoin = present(
    notedPresence(afterLeave, {
      present: ['alice'],
      people: ['alice', 'bob'],
      nowMs: joinAt,
      departed: [],
      connectedAt: { alice: joinAt },
    }),
    'late join'
  );
  expect(afterJoin).toEqual({
    bob: { here: false, since: t2 },
    alice: { here: true, since: joinAt },
  });
  expect(awayClaimAtMs(GAME, 'alice', afterJoin)).toBe(t2 + 130_000);
  expect(() =>
    claimWin(GAME, 'alice', { presence: afterJoin, nowMs: t2 + 129_999 })
  ).toThrow('Your opponent may still return.');
});

describe('ephemeral join presence hostile inputs', () => {
  test.each<[string, Readonly<Record<string, number>>]>([
    ['missing', {}],
    ['negative', { alice: -1 }],
    ['float', { alice: 1.5 }],
    ['NaN', { alice: Number.NaN }],
    ['infinity', { alice: Number.POSITIVE_INFINITY }],
  ])('falls back to nowMs on %s connectedAt', (_label, bad) => {
    const next = notedPresence(
      {},
      {
        present: ['alice'],
        people: ['alice', 'bob'],
        nowMs: 50_000,
        departed: ['bob'],
        connectedAt: bad,
      }
    );
    expect(next).toEqual({
      alice: { here: true, since: 50_000 },
      bob: { here: false, since: 50_000 },
    });
  });

  test('rejects forged connectedAt/departed commands from players and malformed payloads', async () => {
    const state = await holding(ROOM_GAME);
    const forged = {
      type: asKeyword('chess-match/people-connected'),
      payload: {
        present: ['alice'],
        departed: ['bob'],
        connectedAt: { alice: 1 },
      },
    };
    const fromPlayer = await matchRoomModule.decide(
      state,
      { id: 'forged', ts: 90_000, payload: forged },
      'alice'
    );
    expect(fromPlayer.ok).toBe(false);

    const malformed = {
      type: asKeyword('chess-match/people-connected'),
      payload: {
        present: ['alice'],
        departed: ['bob'],
        connectedAt: { alice: -1 },
      },
    };
    const fromPresence = await matchRoomModule.decide(
      state,
      { id: 'bad', ts: 90_000, payload: malformed },
      ROOM_PRESENCE_IDENTITY
    );
    expect(fromPresence.ok).toBe(false);
  });
});
