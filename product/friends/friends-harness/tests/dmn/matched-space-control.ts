import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { MatchSimulationControl } from '@product/game-session-shared/simulation-match-control';
import type { ServerOperation } from '@product/permissions-shared/server';
import { OperationRefused } from '@product/permissions-shared/server';
import { storedSpacePresence } from '@product/space-membership-shared/stored-space-presence';
import { SPACE_ID } from '@product/space-server-harness/space-tables';
import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
} from '@product/spaces-device-shared/space-device-state';
import { memberIdOf } from '@product/spaces-harness/space-decision-world';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';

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
      readRoom: async (topic) => {
        readTopic = topic;
        return room;
      },
      enqueue: (work) => work(),
      saveLiveState: async () => true,
      commitCommand: async () => undefined,
      broadcast: () => undefined,
      onError: (error) => {
        throw error;
      },
    },
    () => {}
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
