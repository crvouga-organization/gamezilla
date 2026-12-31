import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
  type ReactionBudget,
  type ReactionStore,
} from '@product/game-matchmaking-shared/match-room';
import { matchReactionRuntime } from '@product/game-session-shared/simulation-match-control';
import {
  MatchReaction,
  ReactToMatch,
} from '@product/game-session-shared/simulation-match-input';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  createAuthoritativeFixture,
  type MatchServer,
  MINI_CHESS,
} from './authoritative-turn-match-fixture';
import { continuousRaceGame } from './reference-continuous-game';
import { liveSessionRoom } from './reference-live-session-room';

function seat(server: MatchServer, id: string, clientId = id, play = true) {
  const received: Message[] = [];
  const peer = server.attach({
    id: clientId,
    actor: { id, clientId },
    grants: play
      ? [PERMISSION.gameMultiplayerWatch, PERMISSION.gameMultiplayerPlay]
      : [PERMISSION.gameMultiplayerWatch],
    send(raw) {
      const frame = parseServerToClientWire(raw);
      if (frame?.kind === ROOM_WIRE_KIND.signal) received.push(frame.payload);
    },
  });
  let seq = 0;
  return {
    received,
    send: (payload: unknown) =>
      peer.receive({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.signal,
        id: `signal:${++seq}`,
        ts: seq * 30_000,
        payload: { type: 'chess-match/react', payload },
      }),
  };
}

test('only a seated player on move sends a fixed reaction, never a move or spectator broadcast', async () => {
  const rig = await createAuthoritativeFixture(MINI_CHESS, 'react');
  try {
    const server = rig.server();
    const alice = seat(server, 'alice');
    const bob = seat(server, 'bob');
    const watcher = seat(server, 'carol');
    const readOnly = seat(server, 'alice', 'watching', false);
    const before = structuredClone(await server.readCommittedState());
    await watcher.send('thanks');
    await readOnly.send('thanks');
    await bob.send('thanks');
    await alice.send('free text');
    await alice.send({ id: 'thanks', text: 'anything', from: 'bob' });
    expect(bob.received).toEqual([]);
    expect(alice.received).toEqual([]);
    await alice.send('well-played');
    expect(bob.received).toEqual([
      MatchReaction({ from: 'alice', id: 'well-played' }),
    ]);
    expect(watcher.received).toEqual([]);
    expect(await server.readCommittedState()).toEqual(before);
  } finally {
    await rig.dispose();
  }
});

test('a flood with forged times, another device and room reload cannot buy more reactions', async () => {
  const rig = await createAuthoritativeFixture(MINI_CHESS, 'flood');
  try {
    const server = rig.server();
    const alice = seat(server, 'alice');
    const bob = seat(server, 'bob');
    const second = seat(server, 'alice', 'second');
    await Promise.all(Array.from({ length: 1000 }, () => alice.send('thanks')));
    expect(bob.received).toHaveLength(1);
    rig.time.clock.advance(11_999);
    await second.send('oops');
    expect(bob.received).toHaveLength(1);
    rig.time.clock.advance(1);
    await second.send('oops');
    rig.time.clock.advance(12_000);
    await alice.send('good-game');
    expect(bob.received).toHaveLength(3);
    await server.reload();
    rig.time.clock.advance(12_000);
    await second.send('oops');
    expect(bob.received).toHaveLength(3);
    await server.injectServiceCommand({
      id: 'end',
      identity: ROOM_SERVICE_IDENTITY,
      payload: MultiplayerGameChanged({
        ...rig.seeded,
        outcome: 'white',
        reason: 'resignation',
      }),
      isLast: true,
    });
    await alice.send('good-game');
    await second.send('thanks');
    expect(bob.received).toHaveLength(4);
    const echoes = alice.received.length;
    rig.time.clock.advance(10_000);
    await bob.send('thanks');
    expect(alice.received).toHaveLength(echoes);
    expect(await server.readCommittedState()).toEqual({});
  } finally {
    await rig.dispose();
  }
});

function coldReceiver(
  time: ReturnType<typeof createHarnessClock>,
  messages: Message[]
) {
  return async (reactionStore: ReactionStore) => {
    const fresh = matchReactionRuntime({
      ...time,
      reactionStore,
      broadcast: (message) => messages.push(message),
      saveLiveState: async () => {
        throw new Error('unexpected checkpoint');
      },
      commitCommand: async () => {
        throw new Error('unexpected command');
      },
      enqueue: () => {
        throw new Error('unexpected work');
      },
      onError: (error) => {
        throw error;
      },
    });
    fresh.stateChanged({
      [MATCH_GAME_KEY]: {
        id: 'cold',
        white_id: 'alice',
        black_id: 'bob',
        fen: 'mc:0',
        pgn: '',
        revision: 0,
        turn: 'alice',
        outcome: 'ongoing',
        reason: null,
        paused_at_ms: null,
      },
    });
    await fresh.receiveSignal(
      { id: 'signal:1', ts: 0, payload: ReactToMatch('thanks') },
      'alice',
      { id: 'alice', clientId: 'device' }
    );
    fresh.dispose();
  };
}

test('fresh runtimes recover only the budget and fail closed if saving it fails', async () => {
  const time = createHarnessClock();
  const rows = new Map<string, ReactionBudget>();
  const messages: Message[] = [];
  const store: ReactionStore = {
    read: async (player) => rows.get(player),
    save: async (player, budget) => {
      rows.set(player, budget);
    },
  };
  const receive = coldReceiver(time, messages);
  await receive({
    ...store,
    save: async () => {
      throw new Error('unavailable');
    },
  });
  expect(messages).toHaveLength(0);
  await receive(store);
  await receive(store);
  expect(messages).toHaveLength(1);
  for (let i = 0; i < 4; i++) {
    time.clock.advance(12_000);
    await receive(store);
  }
  expect(messages).toHaveLength(3);
  expect([...rows.entries()]).toEqual([['alice', { count: 3, next: 36_000 }]]);
});

test('a reaction on the simulation socket leaves ticks, history and the winner alone', async () => {
  const rig = await liveSessionRoom(false, continuousRaceGame, true);
  try {
    const alice = await rig.connect('alice');
    const bob = await rig.connect('bob');
    await rig.advance(5);
    const before = structuredClone(rig.match());
    const seen: string[] = [];
    bob.live.on(MatchReaction, (reaction) => seen.push(reaction.id));
    alice.live.send(ReactToMatch('nice-move'));
    await rig.settle();
    expect(seen).toEqual(['nice-move']);
    expect(rig.match()).toEqual(before);
    await rig.advance(60);
    expect(rig.match()).toMatchObject({
      outcome: 'white',
      reason: 'finish line',
      pgn: '',
    });
    expect(rig.errors).toEqual([]);
  } finally {
    rig.dispose();
  }
});
