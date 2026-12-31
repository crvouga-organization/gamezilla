import {
  createHarnessClock,
  type HarnessClockBundle,
} from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import type { ClientTransport } from '@platform/room-shared/transport';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { scriptedRandom } from '@product/game-session-harness/played-rules';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { spacePresenceOf } from '@product/permissions-shared/people';
import {
  OperationRefused,
  type ServerCase,
} from '@product/permissions-shared/server';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { SPACE_ID } from '@product/space-server-harness/space-tables';
import { answerOfRoomCommand } from '@product/spaces-harness/room-command-probe';
import { roomHistoryDisclosed } from '@product/spaces-harness/room-history-observation';
import { memberIdOf } from '@product/spaces-harness/space-decision-world';
import { spaceRoomGrants } from '@product/spaces-server/space-room-grants';
import type { HarnessRoomNode } from '@product/test-world-harness/composition';

export type RoomWorld = HarnessClockBundle & {
  readonly game: HarnessGame;
  readonly node: HarnessRoomNode;
  readonly c: ServerCase;
  readonly nextId: () => string;
  readonly host: string;
  readonly connections: Map<string, ClientTransport>;
};

export function createDecisionRoom(
  game: HarnessGame,
  c: ServerCase
): RoomWorld {
  const time = createHarnessClock({ startMs: c.nowMs });
  let ids = 0;
  const nextId = () => `decision-choice-${++ids}`;
  const rules = createTurnGames([game.shared.registration]);
  const random =
    isTurnHarnessGame(game) && game.fixtures.knownDeal !== undefined
      ? scriptedRandom(game.fixtures.knownDeal.draws)
      : () => 0.5;
  const node = createInProcessRoomNode(
    { ...time, createId: nextId, random, seed: 1n },
    {
      games: [game.shared],
      gateway: {
        roomGrants: async ({ topic, actor }) => {
          const ctx = { db: c.db, topic, actor, nowMs: c.nowMs };
          return [
            ...((await spaceRoomGrants(ctx)) ?? []),
            ...((await createGameSessionServer(
              node.services,
              rules
            ).roomGrants?.(ctx)) ?? []),
          ];
        },
      },
    }
  );
  return {
    ...time,
    game,
    c,
    node,
    nextId,
    connections: new Map(),
    host: spacePresenceOf(c.input) === 'host' ? memberIdOf(c) : 'someone-else',
  };
}

export const decisionClientId = (identity: string) =>
  `${identity}-decision-client`;

export function decisionConnection(
  w: RoomWorld,
  identity: string
): ClientTransport {
  const existing = w.connections.get(identity);
  if (existing !== undefined) return existing;
  const transport = w.node.createTransport({
    topic: `space:${SPACE_ID}`,
    module: 'space',
    identity,
    installId:
      identity === memberIdOf(w.c) ? w.c.env.deviceId : `${identity}-device`,
    clientId: decisionClientId(identity),
    apiUrl: '',
    clock: w.clock,
    timers: w.timers,
    random: () => 0.5,
    getSessionToken: () => null,
  });
  w.connections.set(identity, transport);
  return transport;
}

export async function sendDecisionMessage(
  w: RoomWorld,
  identity: string,
  payload: Message
): Promise<void> {
  const game = () => {
    const state = w.node.inspect(`space:${SPACE_ID}`)?.committedState;
    return JSON.stringify(
      state === undefined ? null : GameSessionsAttr.from(state)
    );
  };
  let before = game();
  const answer = await answerOfRoomCommand(w.node, {
    spaceId: SPACE_ID,
    identity,
    installId:
      identity === memberIdOf(w.c) ? w.c.env.deviceId : `${identity}-device`,
    payload,
    clientId: decisionClientId(identity),
    commandId: w.nextId(),
    nowMs: w.c.nowMs,
    clock: w.clock,
    timers: w.timers,
    transport: decisionConnection(w, identity),
    beforeSend: async () => {
      for (let turn = 0; turn < 4; turn++)
        await w.node.services.read(`space:${SPACE_ID}`);
      before = game();
    },
  });
  if (answer.kind !== 'rejected') return;
  if (game() !== before)
    throw new Error('a denied room command changed the game');
  throw new OperationRefused(answer.error.type);
}

export async function settleDecisionConnection(
  w: RoomWorld,
  identity: string
): Promise<void> {
  const transport = decisionConnection(w, identity);
  try {
    if (!transport.isConnected) await transport.connect();
  } catch (cause) {
    if (cause instanceof Error && cause.message === 'not in the space')
      throw new OperationRefused(cause.message);
    throw cause;
  }
  for (let turn = 0; turn < 4; turn++)
    await w.node.services.read(`space:${SPACE_ID}`);
}

export async function choice(
  w: RoomWorld,
  identity: string,
  input: GameSessionInput
): Promise<void> {
  await settleDecisionConnection(w, identity);
  const state = w.node.inspect(`space:${SPACE_ID}`)?.committedState;
  const game =
    state === undefined ? null : GameSessionsAttr.from(state).current;
  await sendDecisionMessage(
    w,
    identity,
    ChangeGameSession({
      ...input,
      gameId: game?.id ?? null,
      revision: game?.revision ?? 0,
    })
  );
}

export async function watchDecisionRoom(w: RoomWorld): Promise<void> {
  try {
    const disclosed = await roomHistoryDisclosed(
      decisionConnection(w, memberIdOf(w.c)),
      w.timers
    );
    if (!disclosed) throw new OperationRefused('not in the space');
  } catch (cause) {
    if (cause instanceof Error && cause.message === 'not in the space')
      throw new OperationRefused(cause.message);
    throw cause;
  }
}
