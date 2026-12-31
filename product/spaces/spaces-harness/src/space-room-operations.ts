import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import type { ServerOperation } from '@product/permissions-shared/server';
import { OperationRefused } from '@product/permissions-shared/server';
import { createInProcessRoomNode } from '@product/space-server-harness/in-process-room-node';
import { SPACE_ID } from '@product/space-server-harness/space-tables';
import { spaceRoomGrants } from '@product/spaces-server/space-room-grants';
import { Increment } from '@product/spaces-shared/counter';
import type { GameDefinition } from '@product/spaces-shared/game';
import {
  CLASSROOM_SCREEN,
  SelectGame,
  ShowGameScreen,
} from '@product/spaces-shared/games';
import { spaceConnectionView } from '@product/spaces-shared/space-module';
import { createSpaceRoomAuthorizer } from '@product/spaces-shared/space-room-authorize';
import type { HarnessRoomGateway } from '@product/test-world-harness/composition';
import { answerOfRoomCommand } from './room-command-probe';
import { memberIdOf } from './space-decision-world';

export function roomCommandOperation(
  payload: Message,
  options: { readonly games?: readonly GameDefinition[] } = {}
): ServerOperation {
  return async (c) => {
    const { clock, timers } = createHarnessClock({ startMs: c.nowMs });
    let ids = 0;
    const gateway: HarnessRoomGateway = {
      roomGrants: ({ topic, actor }) =>
        spaceRoomGrants({ db: c.db, topic, actor, nowMs: c.nowMs }) ??
        Promise.resolve([]),
    };
    const node = createInProcessRoomNode(
      {
        clock,
        timers,
        createId: () => `room-id-${String(++ids)}`,
        random: () => 0.5,
        seed: 1n,
      },
      { games: options.games ?? [], gateway }
    );
    try {
      const answer = await answerOfRoomCommand(node, {
        spaceId: SPACE_ID,
        identity: memberIdOf(c),
        installId: c.env.deviceId,
        payload,
        commandId: `room-command-${payload.type.replace(/[^a-z0-9-]/g, '-')}`,
        nowMs: c.nowMs,
        clock,
        timers,
      });
      if (answer.kind === 'rejected') {
        throw new OperationRefused(answer.error.type);
      }
    } finally {
      node.dispose();
    }
  };
}

export const chooseGame: ServerOperation = roomCommandOperation(
  SelectGame({ game: null })
);

export const runRoom: ServerOperation = async (c) => {
  const grants = await spaceRoomGrants({
    db: c.db,
    topic: 'space:' + SPACE_ID,
    actor: {
      memberId: memberIdOf(c),
      deviceId: c.env.deviceId,
      accountId: c.env.accountId,
    },
    nowMs: c.nowMs,
  });
  if (spaceConnectionView(grants).mode !== 'authority')
    throw new OperationRefused('no room authority');
};

export const takePartInSpace: ServerOperation = async (c) => {
  const topic = `space:${SPACE_ID}`;
  const grants = await spaceRoomGrants({
    db: c.db,
    topic,
    actor: {
      memberId: memberIdOf(c),
      deviceId: c.env.deviceId,
      accountId: c.env.accountId,
    },
    nowMs: c.nowMs,
  });
  const verdict = await createSpaceRoomAuthorizer([])(
    memberIdOf(c),
    topic,
    { id: 'take-part', ts: c.nowMs, payload: Increment({}) },
    grants
  );
  if (!verdict.ok) throw new OperationRefused(verdict.reason);
};

export const showSpaceScreen: ServerOperation = roomCommandOperation(
  ShowGameScreen({ screen: 'puzzle' })
);

export const leadSpaceClassroom: ServerOperation = roomCommandOperation(
  ShowGameScreen({ screen: CLASSROOM_SCREEN })
);
