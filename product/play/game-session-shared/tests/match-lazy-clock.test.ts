import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import { RoomServer } from '@platform/room-server/room-server';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomTopic,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  SeatControlChanged,
  SubmitMatchDecision,
} from '@product/game-matchmaking-shared/simulation-execution';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { MINI_CHESS } from './authoritative-turn-match-fixture';

const START_MS = 1_700_000_000_000;
const MATCH_GAME_ID = 'lazy-clock-match';
const ALICE_CONTROL = { clientId: 'client-alice', token: 'tok-alice' };

function initialSeededMatch(): MatchRoomGame {
  return {
    id: MATCH_GAME_ID,
    white_id: 'alice',
    black_id: 'bob',
    fen: MINI_CHESS.registration.rules.initial(),
    pgn: '',
    revision: 0,
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    time_control: '1+0',
    white_ms: 60_000,
    black_ms: 60_000,
    clock_at_ms: START_MS,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    stakes: 'rated',
  };
}

async function seedMatchRoom(
  server: RoomServer<RoomState, Message, Message, string>
): Promise<void> {
  await server.injectCommand({
    id: 'seed',
    identity: ROOM_SERVICE_IDENTITY,
    payload: MultiplayerGameChanged(initialSeededMatch()),
  });
  await server.injectCommand({
    id: 'seed-control',
    identity: ROOM_SERVICE_IDENTITY,
    payload: SeatControlChanged({
      ownerId: 'alice',
      clientId: ALICE_CONTROL.clientId,
      tokenHash: await hashControlToken(ALICE_CONTROL.token),
      epoch: 1,
    }),
  });
}

async function openMatchRoom() {
  const { clock } = createHarnessClock({ startMs: START_MS });
  const rules = createTurnGames([MINI_CHESS.registration]);
  const scheduled: Message[] = [];
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: matchRoomTopic(MATCH_GAME_ID),
    module: simulationMatchRoom(rules),
    storage: new InMemoryRoomStorage(),
    clock,
    effectHandlers: [
      {
        apply: async (effect) => {
          if (ScheduleEffect.is(effect)) scheduled.push(effect);
          return true;
        },
      },
    ],
  });
  await server.ready;
  await seedMatchRoom(server);
  const frames: Record<string, ServerToClientWire[]> = { alice: [], bob: [] };
  let ids = 0;
  const attach = (who: 'alice' | 'bob') =>
    server.attach({
      id: `conn-${who}`,
      actor: { id: who, clientId: `client-${who}` },
      grants: [],
      send: (frame) => {
        const parsed = parseServerToClientWire(frame);
        if (parsed !== null) frames[who]?.push(parsed);
      },
    });
  const peers = { alice: attach('alice'), bob: attach('bob') };
  const send = (who: 'alice' | 'bob', payload: Message, forgedTs: number) =>
    peers[who].receive({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.command,
      id: `cmd-${String((ids += 1))}`,
      ts: forgedTs,
      payload,
    });
  return { server, clock, scheduled, frames, send };
}

test('active match moves arm zero DO clock schedules and forged late move is refused with CHESS_GAME_OVER', async () => {
  const match = await openMatchRoom();
  try {
    await match.send(
      'alice',
      SubmitMatchMove({ gameId: MATCH_GAME_ID, revision: 0, uci: 'f2f3' }),
      START_MS
    );
    match.clock.advance(2_000);
    await match.send(
      'bob',
      SubmitMatchMove({ gameId: MATCH_GAME_ID, revision: 1, uci: 'e7e5' }),
      START_MS + 2_000
    );
    expect(match.scheduled).toEqual([]);

    match.clock.advance(60_000);
    match.frames['alice'] = [];
    await match.send(
      'alice',
      SubmitMatchMove({ gameId: MATCH_GAME_ID, revision: 2, uci: 'g2g4' }),
      START_MS + 2_001
    );
    expect(match.frames['alice']?.[0]).toMatchObject({
      kind: 'rejected',
      error: { code: 'CHESS_GAME_OVER' },
    });

    for (const kind of ['claim-win', 'claim-draw'] as const) {
      const receipt = await match.server.injectServiceCommand({
        id: `claim-${kind}`,
        identity: ROOM_SERVICE_IDENTITY,
        payload: DecideMultiplayerGame({
          gameId: MATCH_GAME_ID,
          actorId: 'alice',
          kind,
        }),
      });
      expect(receipt).toMatchObject({
        ok: false,
        error: { code: 'CHESS_GAME_OVER' },
      });
    }

    const synced = await match.server.injectServiceCommand({
      id: 'sync-timeout',
      identity: ROOM_SERVICE_IDENTITY,
      payload: DecideMultiplayerGame({
        gameId: MATCH_GAME_ID,
        actorId: ROOM_SERVICE_IDENTITY,
        kind: 'sync',
      }),
    });
    expect(synced.ok).toBe(true);
    expect(matchRoomGame(match.server.getCommittedState())).toMatchObject({
      outcome: 'black',
      reason: 'timeout',
      white_ms: 0,
    });
  } finally {
    match.server.dispose();
  }
});

test('resign after flag fall settles authoritative timeout instead of resignation', async () => {
  const match = await openMatchRoom();
  try {
    await match.send(
      'alice',
      SubmitMatchMove({ gameId: MATCH_GAME_ID, revision: 0, uci: 'f2f3' }),
      START_MS
    );
    match.clock.advance(2_000);
    await match.send(
      'bob',
      SubmitMatchMove({ gameId: MATCH_GAME_ID, revision: 1, uci: 'e7e5' }),
      START_MS + 2_000
    );
    match.clock.advance(60_000);
    await match.send(
      'alice',
      SubmitMatchDecision({
        gameId: MATCH_GAME_ID,
        kind: 'resign',
        spaceControl: ALICE_CONTROL,
      }),
      START_MS + 2_500
    );
    expect(matchRoomGame(match.server.getCommittedState())).toMatchObject({
      outcome: 'black',
      reason: 'timeout',
      white_ms: 0,
    });
  } finally {
    match.server.dispose();
  }
});
