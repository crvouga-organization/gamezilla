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
import {
  matchPresence,
  notedPresence,
} from '@product/game-matchmaking-shared/match-presence';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';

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
    expect(matchPresence(state)['bob']).toEqual({
      here: true,
      since: 4_000,
      waitedMs: 2_000,
    });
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
        counted: true,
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

describe('the waiting a match room holds against a player', () => {
  test('adds up how long the other player was kept waiting, and only that', async () => {
    let state = await holding(ROOM_GAME);
    const at = async (
      people: readonly string[],
      ts: number,
      details?: RoomPresenceDetails
    ) => {
      state = await connectedNow(state, people, ts, details);
      return matchPresence(state);
    };
    await at(['alice', 'bob'], 1_000);
    await at(['alice'], 10_000, {
      departed: ['bob'],
      connectedAt: { alice: 1_000 },
    });
    expect(await at(['alice', 'bob'], 30_000)).toEqual({
      alice: { here: true, since: 1_000 },
      bob: { here: true, since: 30_000, waitedMs: 20_000 },
    });

    await at(['alice'], 40_000);
    expect(await at([], 45_000)).toEqual({
      alice: { here: false, since: 45_000 },
      bob: { here: false, since: 40_000, waitedMs: 25_000 },
    });
    expect(await at(['alice'], 100_000)).toMatchObject({
      alice: { here: true, since: 100_000 },
      bob: { here: false, since: 40_000, waitedMs: 25_000 },
    });
    expect((await at(['alice', 'bob'], 110_000))['bob']).toEqual({
      here: true,
      since: 110_000,
      waitedMs: 35_000,
    });
  });

  test.each([
    ['before both have moved', { ...ROOM_GAME, revision: 1 }],
    ['while the game is paused', { ...ROOM_GAME, paused_at_ms: 2_000 }],
    [
      'in a game for four',
      { ...ROOM_GAME, revision: 4, red_id: 'carol', blue_id: 'dave' },
    ],
  ])('holds no waiting against anybody %s', async (_when, game) => {
    let state = await holding(game);
    state = await connectedNow(state, ['alice', 'bob'], 1_000);
    state = await connectedNow(state, ['alice'], 2_000, {
      departed: ['bob'],
      connectedAt: { alice: 1_000 },
    });
    state = await connectedNow(state, ['alice', 'bob'], 50_000);
    expect(matchPresence(state)['bob']).toEqual({ here: true, since: 50_000 });
  });
});

test('a match room starts the wait over when a paused game goes on', async () => {
  let state = await holding(ROOM_GAME);
  state = await connectedNow(state, ['alice', 'bob'], 1_000);
  state = await connectedNow(state, ['alice'], 5_000, {
    departed: ['bob'],
    connectedAt: { alice: 1_000 },
  });
  const told = async (game: MatchRoomGame, ts: number) => {
    state = await accept(
      state,
      { id: `told-${ts}`, ts, payload: MultiplayerGameChanged(game) },
      ROOM_SERVICE_IDENTITY
    );
  };
  await told({ ...ROOM_GAME, paused_at_ms: 10_000 }, 10_000);
  expect(matchPresence(state)['bob']?.since).toBe(5_000);
  await told(ROOM_GAME, 500_000);
  expect(matchPresence(state)).toEqual({
    alice: { here: true, since: 1_000 },
    bob: { here: false, since: 500_000 },
  });
});
