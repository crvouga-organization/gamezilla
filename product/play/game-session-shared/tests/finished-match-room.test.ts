import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  emptyMatchRoomIfOver,
  replayEndedLiveMatchCommand,
  runLiveMatchCommand,
} from '@product/game-matchmaking-shared/live-match-command';
import { matchPresence } from '@product/game-matchmaking-shared/match-presence';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { synchronizeLiveMatchMutation } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import {
  createAuthoritativeFixture,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'chess-over-1';
const FOOLS_MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];

type Fixture = Awaited<ReturnType<typeof createAuthoritativeFixture>>;
type Player = Awaited<ReturnType<Fixture['connect']>>;

const publish = (
  f: Fixture,
  id: string,
  game: MatchRoomGame | MultiplayerGame,
  isLast: boolean
) =>
  f.server().injectServiceCommand({
    id,
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(game),
    isLast,
  });

const savedEntries = (f: Fixture) =>
  f.storage.exportTopic(f.topic)?.entries ?? [];

const shownTo = ({ client }: Player) => matchRoomGame(client.confirmed.read());

async function playToTheEnd(f: Fixture): Promise<readonly [Player, Player]> {
  const alice = await f.connect('alice');
  const bob = await f.connect('bob');
  for (const [revision, uci] of FOOLS_MATE.entries()) {
    const { client } = revision % 2 === 0 ? alice : bob;
    const sent = await client
      .command(SubmitMatchMove({ gameId: GAME_ID, revision, uci }))
      .wait();
    expect(sent.kind).toBe('committed');
    await alice.transport.flush();
    await bob.transport.flush();
  }
  return [alice, bob];
}

test('a player who is there before the match is not written until they leave', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    f.storage.clearTopic(f.topic);
    await f.coldRestart();
    const alice = await f.connect('alice');
    await f.server().readCommittedState();
    expect(savedEntries(f)).toEqual([]);
    await publish(f, 'arrives', f.seeded, false);
    await f.server().readCommittedState();
    expect(matchPresence(f.server().getCommittedState())).toEqual({});
    expect(savedEntries(f)).toHaveLength(1);
    f.time.clock.advance(5_000);
    const disconnectTs = f.time.clock.now();
    alice.client.close();
    alice.transport.destroy();
    await f.server().readCommittedState();
    expect(matchPresence(f.server().getCommittedState())).toEqual({
      alice: { here: false, since: disconnectTs },
    });
  } finally {
    await f.dispose();
  }
});

test('a visitor who leaves before the match arrives is not recorded away', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    f.storage.clearTopic(f.topic);
    await f.coldRestart();
    const bob = await f.connect('bob');
    await f.server().readCommittedState();
    bob.client.close();
    bob.transport.destroy();
    await f.server().readCommittedState();
    await publish(f, 'arrives', f.seeded, false);
    await f.server().readCommittedState();
    expect(matchPresence(f.server().getCommittedState())).toEqual({});
    expect(savedEntries(f)).toHaveLength(1);
  } finally {
    await f.dispose();
  }
});

test('the room of a match tells everybody the saved result and is empty, and no visit fills it again', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    const players = await playToTheEnd(f);
    const over = present(
      matchRoomGame(f.server().getCommittedState()),
      'the match in its room'
    );
    expect(savedEntries(f).length).toBeGreaterThan(FOOLS_MATE.length);
    const saved = { ...over, black_rating_diff: 8 };
    expect((await publish(f, 'result', saved, true)).ok).toBe(true);
    for (const player of players) {
      await player.transport.flush();
      expect(shownTo(player)).toMatchObject({
        outcome: 'black',
        reason: 'checkmate',
        black_rating_diff: 8,
      });
    }
    expect(savedEntries(f)).toEqual([]);

    const carol = await f.connect('carol');
    await carol.transport.flush();
    expect(shownTo(carol)).toBeNull();
    const offered = { ...saved, rematch_offer_by: 'alice' };
    expect((await publish(f, 'rematch-offer', offered, true)).ok).toBe(true);
    await f.coldRestart();
    await f.server().readCommittedState();
    expect(savedEntries(f)).toEqual([]);
  } finally {
    await f.dispose();
  }
});

async function finishedAndEmptied(f: Fixture) {
  await playToTheEnd(f);
  await f.db.transaction((tx) =>
    synchronizeLiveMatchMutation.run(
      { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
      { gameId: GAME_ID, requestId: 'the-end' }
    )
  );
  const games = new MultiplayerGameRepository(f.db);
  const saved = present(await games.byId(GAME_ID), 'the saved match');
  expect(saved.outcome).toBe('black');
  await publish(f, 'result', saved, true);
  expect(savedEntries(f)).toEqual([]);
  const rooms = present(f.env.rooms, 'the room service');
  return { saved, at: { rooms, games } };
}

const aborting = { kind: 'abort', actorId: 'alice' } as const;

const answerTo = (command: Promise<unknown>) =>
  command.catch((refusal: unknown) => refusal);

test('a command that still took the match for unfinished is not decided in its emptied room, and leaves nothing there', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    const { at } = await finishedAndEmptied(f);
    let beganRoom = false;
    const rooms: typeof at.rooms = {
      ...at.rooms,
      send: (topic, id, payload, options) => {
        if (options?.mayBegin === true) beganRoom = true;
        return at.rooms.send(topic, id, payload, options);
      },
    };
    expect(
      await answerTo(
        runLiveMatchCommand({ ...at, rooms }, f.seeded, aborting, 'too-late')
      )
    ).toBeNull();
    expect(beganRoom).toBe(false);
    expect(savedEntries(f)).toEqual([]);
  } finally {
    await f.dispose();
  }
});

test('a command whose match ends while it starts the room leaves nothing there', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    const { at, saved } = await finishedAndEmptied(f);
    f.storage.clearTopic(f.topic);
    await f.coldRestart();
    const readings: MultiplayerGame[] = [f.seeded, saved];
    const games = { byId: async () => readings.shift() ?? saved };
    expect(
      await answerTo(
        runLiveMatchCommand({ ...at, games }, f.seeded, aborting, 'just')
      )
    ).toBeNull();
    expect(savedEntries(f)).toEqual([]);
  } finally {
    await f.dispose();
  }
});

test('a command that finds the room emptied between its two calls is not decided there either', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    f.storage.clearTopic(f.topic);
    await f.coldRestart();
    const { rooms, games } = {
      rooms: present(f.env.rooms, 'the room service'),
      games: new MultiplayerGameRepository(f.db),
    };
    const emptiedAfterSeed: typeof rooms = {
      ...rooms,
      send: async (topic, id, payload, options) => {
        const receipt = await rooms.send(topic, id, payload, options);
        if (MultiplayerGameChanged.is(payload) && options?.mayBegin === true) {
          await f.storage.forget(f.topic);
          await f.server().reload();
        }
        return receipt;
      },
    };
    expect(
      await answerTo(
        runLiveMatchCommand(
          { rooms: emptiedAfterSeed, games },
          f.seeded,
          aborting,
          'in-between'
        )
      )
    ).toBeNull();
    expect(savedEntries(f)).toEqual([]);
  } finally {
    await f.dispose();
  }
});

test.each([
  ['still shows it running', {}],
  ['shows another end', { outcome: 'black', reason: 'resignation' }],
] as const)(
  'a command on a match that is over empties a room that %s',
  async (_name, shown) => {
    const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
    try {
      const { at, saved } = await finishedAndEmptied(f);
      await f.coldRestart();
      await publish(f, 'old-news', { ...f.seeded, ...shown }, false);
      expect(savedEntries(f)).toHaveLength(1);
      expect(
        await answerTo(
          replayEndedLiveMatchCommand(at, saved, aborting, 'again')
        )
      ).toBeNull();
      expect(savedEntries(f)).toEqual([]);
    } finally {
      await f.dispose();
    }
  }
);

test('delayed opening cannot give a finished match a playable board again', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    await finishedAndEmptied(f);
    const late = await publish(f, 'delayed-opening', f.seeded, false);
    expect(late.ok).toBe(true);
    expect(matchRoomGame(f.server().getCommittedState())).toBeNull();
    expect(savedEntries(f)).toEqual([]);
  } finally {
    await f.dispose();
  }
});

test('cleanup repeats a lost farewell with the same command id', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, GAME_ID);
  try {
    const { at } = await finishedAndEmptied(f);
    const ids: string[] = [];
    const rooms: typeof at.rooms = {
      ...at.rooms,
      send: async (topic, id, payload, options) => {
        ids.push(id);
        const reply = await at.rooms.send(topic, id, payload, options);
        if (ids.length === 1) throw new Error('lost answer');
        return reply;
      },
    };
    expect(await emptyMatchRoomIfOver({ ...at, rooms }, GAME_ID)).toBe(true);
    expect(ids).toEqual([`match:${GAME_ID}:over`, `match:${GAME_ID}:over`]);
    expect(savedEntries(f)).toEqual([]);
  } finally {
    await f.dispose();
  }
});
