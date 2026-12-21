import { MatchSimulationControl } from '@libs/game-session-shared-ts/simulation-match-control';
import type { ServerOperation } from '@libs/permissions-shared-ts/server';
import { OperationRefused } from '@libs/permissions-shared-ts/server';
import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
} from '@libs/spaces-device-shared-ts/space-device-state';
import {
  memberIdOf,
  SPACE_ID,
} from '@libs/spaces-harness-ts/space-decision-world';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { storedSpacePresence } from '@libs/spaces-shared-ts/stored-space-presence';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';

export const controlMatchedGame: ServerOperation = async (c) => {
  const id = memberIdOf(c);
  const clientId = c.env.deviceId;
  const presence = await storedSpacePresence(c.db, SPACE_ID, {
    memberId: id,
    deviceId: clientId,
    accountId: c.env.accountId,
  });
  const proof = {
    spaceId: SPACE_ID,
    clientId,
    token: initialSpaceDeviceToken(clientId),
  };
  const room = {
    ...SpaceMembersRoomAttr.hostMemberId(
      presence === 'host' ? id : 'someone-else'
    ),
    ...SpaceMembersRoomAttr.seats(
      presence === null
        ? {}
        : {
            [id]: { joinedAt: new Date(c.nowMs).toISOString() },
          }
    ),
    ...SpaceDeviceControlAttr.controls({ [id]: proof }),
    ...SpaceDeviceControlAttr.roster([{ id, clientId }]),
  };
  let readTopic: string | undefined;
  const control = new MatchSimulationControl(
    {
      ...createHarnessClock({ startMs: c.nowMs }),
      readRoom: (topic) =>
        new Promise((resolve) => {
          readTopic = topic;
          resolve(room);
        }),
      enqueue: (work) => work(),
      saveLiveState: () => Promise.resolve(true),
      commitCommand: () => Promise.resolve(undefined),
      broadcast: () => undefined,
      onError: (error) => {
        throw error;
      },
    },
    () => undefined
  );
  try {
    const accepted = await control.accept(id, proof);
    if (readTopic !== 'space:' + SPACE_ID)
      throw new Error('The match did not consult its source space');
    if (!accepted)
      throw new OperationRefused('cannot control the matched game');
  } finally {
    control.dispose();
  }
};
