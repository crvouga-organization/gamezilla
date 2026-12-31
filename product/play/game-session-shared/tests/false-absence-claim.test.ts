import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  createMessageNamespace,
  type Message,
} from '@platform/message-shared/message';
import { ROOM_WIRE_KIND } from '@platform/room-shared/wire';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { runLiveMatchCommand } from '@product/game-matchmaking-shared/live-match-command';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  DRAWN_BY_ABSENCE,
  MATCH_AWAY_MS,
  matchPresence,
  STAYED_AWAY,
} from '@product/game-matchmaking-shared/match-presence';
import {
  MATCH_ROOM_MODULE,
  MultiplayerGameChanged,
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  createAuthoritativeFixture,
  MINI_CHESS,
  sendRawWireCommand,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'chess-false-absence';
const MAY_RETURN = 'Your opponent may still return.';
const GRANTS = [
  PERMISSION.gameMultiplayerPlay,
  PERMISSION.gameMultiplayerWatch,
];

type Fixture = Awaited<ReturnType<typeof createAuthoritativeFixture>>;
type Player = Awaited<ReturnType<Fixture['connect']>>;

async function whileUnderWay(
  play: (game: Awaited<ReturnType<typeof underWay>>) => Promise<void>
): Promise<void> {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    await play(await underWay(f));
  } finally {
    await f.dispose();
  }
}

async function underWay(f: Fixture) {
  const alice = await f.connect('alice');
  const bob = await f.connect('bob');
  for (const [revision, step] of [
    { player: alice, uci: 'f2f3' },
    { player: bob, uci: 'e7e5' },
  ].entries()) {
    const sent = await step.player.client
      .command(SubmitMatchMove({ gameId: GAME_ID, revision, uci: step.uci }))
      .wait();
    expect(sent.kind).toBe('committed');
    await alice.transport.flush();
    await bob.transport.flush();
  }
  expect(
    f
      .server()
      .getRoster()
      .map((actor) => actor.id)
      .sort()
  ).toEqual(['alice', 'bob']);
  expect(matchPresence(room(f))).toEqual({});
  const claim = (
    kind: 'claim-win' | 'claim-draw' | 'sync',
    actorId: string,
    requestId: string
  ) =>
    runLiveMatchCommand(
      {
        rooms: present(f.env.rooms, 'the room service'),
        games: new MultiplayerGameRepository(f.db),
      },
      f.seeded,
      { kind, actorId },
      requestId
    );
  return { f, alice, bob, claim };
}

const room = (f: Fixture) => f.server().getCommittedState();

async function noted(f: Fixture, person: string, here: boolean) {
  for (let turn = 0; turn < 1_000; turn++) {
    if (matchPresence(room(f))[person]?.here === here) return;
    await Promise.resolve();
  }
  throw new Error(
    `the room never noted ${person} as ${here ? 'here' : 'away'}`
  );
}

function close(player: Player): void {
  player.client.close();
  player.transport.destroy();
}

async function leave(f: Fixture, person: string, player: Player) {
  close(player);
  await noted(f, person, false);
}

async function comeBack(f: Fixture, person: string): Promise<Player> {
  const player = await f.connect(person);
  await noted(f, person, true);
  return player;
}

const forged = createMessageNamespace(MATCH_ROOM_MODULE);
const anything = (_value: unknown): _value is unknown => true;

function lies(f: Fixture): Record<string, Message> {
  const game = present(matchRoomGame(room(f)), 'the running game');
  const submit = forged('submit-decision', anything);
  const bobGone = {
    alice: { here: true, since: 0 },
    bob: { here: false, since: 0 },
  };
  return {
    'only I am connected': forged(
      'people-connected',
      anything
    )({
      present: ['alice'],
      departed: ['bob'],
      connectedAt: { alice: 0 },
    }),
    'bob has been gone since the start': forged(
      'presence-changed',
      anything
    )(bobGone),
    'the server decided my claim': DecideMultiplayerGame({
      kind: 'claim-win',
      actorId: 'alice',
      gameId: GAME_ID,
    }),
    'the server decided my draw': DecideMultiplayerGame({
      kind: 'claim-draw',
      actorId: 'alice',
      gameId: GAME_ID,
    }),
    'a room decision can skip the win check': submit({
      gameId: GAME_ID,
      spaceId: 'alice-space',
      kind: 'claim-win',
    }),
    'a room decision can skip the draw check': submit({
      gameId: GAME_ID,
      spaceId: 'alice-space',
      kind: 'claim-draw',
    }),
    'the game is already won': MultiplayerGameChanged({
      ...game,
      outcome: 'white',
      reason: STAYED_AWAY,
      turn: '',
    }),
  };
}

test('a client that says its opponent left changes neither the room nor the game', () =>
  whileUnderWay(async ({ f, claim }) => {
    f.time.clock.advance(3 * MATCH_AWAY_MS.grace);
    const before = room(f);

    for (const [index, [lie, payload]] of Object.entries(lies(f)).entries()) {
      const answers = await sendRawWireCommand(f.server(), {
        identity: 'alice',
        grants: GRANTS,
        id: `lie-${index}`,
        ts: 0,
        payload,
      });
      expect(
        answers.find((answer) => answer.kind === ROOM_WIRE_KIND.rejected),
        `the server refuses: ${lie}`
      ).toBeDefined();
      expect(matchRoomGame(room(f))).toEqual(matchRoomGame(before));
      expect(matchPresence(room(f))).toEqual(matchPresence(before));
      expect(
        f
          .server()
          .getRoster()
          .some((actor) => actor.id === 'bob')
      ).toBe(true);
    }
    for (const kind of ['claim-win', 'claim-draw'] as const)
      await expect(claim(kind, 'alice', `after-lies:${kind}`)).rejects.toThrow(
        MAY_RETURN
      );
  }));

test('a client cannot post an earlier time to make the absence longer', () =>
  whileUnderWay(async ({ f, bob, claim }) => {
    await leave(f, 'bob', bob);
    const leftAt = f.time.clock.now();
    for (const ts of [0, leftAt + 10 * MATCH_AWAY_MS.grace]) {
      const answers = await sendRawWireCommand(f.server(), {
        identity: 'alice',
        grants: GRANTS,
        id: `clock-${ts}`,
        ts,
        payload: forged(
          'people-connected',
          anything
        )({ present: ['alice'], nowMs: ts }),
      });
      expect(answers.some(({ kind }) => kind === ROOM_WIRE_KIND.rejected)).toBe(
        true
      );
    }
    expect(matchPresence(room(f))).toMatchObject({
      bob: { here: false, since: leftAt },
    });
    await expect(claim('claim-win', 'alice', 'early')).rejects.toThrow(
      MAY_RETURN
    );
  }));

test('an opponent who still has one device open has not left', () =>
  whileUnderWay(async ({ f, bob, claim }) => {
    const phone = await f.connect('bob', GRANTS, 'bob-phone');
    close(bob);
    f.time.clock.advance(3 * MATCH_AWAY_MS.grace);
    await expect(claim('claim-win', 'alice', 'one-device')).rejects.toThrow(
      MAY_RETURN
    );
    await leave(f, 'bob', phone);
    f.time.clock.advance(MATCH_AWAY_MS.grace);
    expect(await claim('claim-win', 'alice', 'no-device')).toMatchObject({
      outcome: 'white',
      reason: STAYED_AWAY,
    });
  }));

test('the player who left has nothing to claim, nor does somebody who watches', () =>
  whileUnderWay(async ({ f, bob, claim }) => {
    await leave(f, 'bob', bob);
    f.time.clock.advance(3 * MATCH_AWAY_MS.grace);
    await expect(claim('claim-win', 'bob', 'the-one-who-left')).rejects.toThrow(
      MAY_RETURN
    );
    expect(await claim('claim-draw', 'carol', 'a-watcher')).toBeNull();
    expect(matchRoomGame(room(f))).toMatchObject({ outcome: 'ongoing' });
  }));

test('the player who waited may take a draw instead of the win', () =>
  whileUnderWay(async ({ f, bob, claim }) => {
    await leave(f, 'bob', bob);
    f.time.clock.advance(MATCH_AWAY_MS.grace - 1);
    await expect(claim('claim-draw', 'alice', 'early')).rejects.toThrow(
      MAY_RETURN
    );
    f.time.clock.advance(1);
    expect(await claim('claim-draw', 'alice', 'in-time')).toMatchObject({
      outcome: 'draw',
      reason: DRAWN_BY_ABSENCE,
    });
    expect(matchRoomGame(room(f))).toMatchObject({ outcome: 'draw' });
  }));

test('neither claim can turn a loss on time into a better result', () =>
  whileUnderWay(async ({ f, bob, claim }) => {
    await leave(f, 'bob', bob);
    f.time.clock.advance(5 * 60_000);
    for (const kind of ['claim-win', 'claim-draw'] as const)
      await expect(claim(kind, 'alice', kind)).rejects.toThrow(
        'The multiplayer game is over.'
      );
    expect(await claim('sync', 'alice', 'clock')).toMatchObject({
      outcome: 'black',
      reason: 'timeout',
    });
  }));

// regression: leaving-again-restarts-the-wait
test('leaving again and again uses the wait up instead of starting it over', () =>
  whileUnderWay(async ({ f, bob, claim }) => {
    let player = bob;
    const almost = MATCH_AWAY_MS.grace - 1_000;
    const returns = Math.ceil(MATCH_AWAY_MS.allowance / almost);
    for (let left = 0; left < returns; left++) {
      await leave(f, 'bob', player);
      f.time.clock.advance(almost);
      player = await comeBack(f, 'bob');
    }
    await leave(f, 'bob', player);
    f.time.clock.advance(MATCH_AWAY_MS.minimum - 1);
    await expect(claim('claim-win', 'alice', 'early')).rejects.toThrow(
      MAY_RETURN
    );
    f.time.clock.advance(1);
    expect(await claim('claim-win', 'alice', 'used-up')).toMatchObject({
      outcome: 'white',
    });
  }));

test('after a restart the first player back must wait for a newly missing opponent', () =>
  whileUnderWay(async ({ f, alice, bob, claim }) => {
    await f.coldRestart();
    close(alice);
    close(bob);
    f.time.clock.advance(2 * MATCH_AWAY_MS.grace);
    await comeBack(f, 'alice');
    expect(matchPresence(room(f))).toMatchObject({
      bob: { here: false, since: f.time.clock.now() },
    });
    f.time.clock.advance(MATCH_AWAY_MS.grace - 1);
    for (const kind of ['claim-win', 'claim-draw'] as const) {
      await expect(claim(kind, 'alice', kind)).rejects.toThrow(MAY_RETURN);
    }
    f.time.clock.advance(1);
    expect(await claim('claim-draw', 'alice', 'after-the-wait')).toMatchObject({
      outcome: 'draw',
      reason: DRAWN_BY_ABSENCE,
    });
  }));

test('a server that starts again after both departures gives the first player back a fresh wait', () =>
  whileUnderWay(async ({ f, alice, bob, claim }) => {
    await leave(f, 'bob', bob);
    await leave(f, 'alice', alice);
    f.time.clock.advance(MATCH_AWAY_MS.grace);
    await f.coldRestart();
    await comeBack(f, 'alice');
    await expect(claim('claim-win', 'alice', 'at-once')).rejects.toThrow(
      MAY_RETURN
    );
    f.time.clock.advance(MATCH_AWAY_MS.grace);
    expect(await claim('claim-win', 'alice', 'after-the-wait')).toMatchObject({
      outcome: 'white',
    });
  }));
