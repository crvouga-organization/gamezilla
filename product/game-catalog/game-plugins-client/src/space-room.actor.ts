import {
  LocalDecisionRequired,
  registeredRoomActorEntry,
} from '@platform/room-client/room-actor';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import { seatedSpaceModule } from '@product/spaces-shared/space-device-runtime';

import { gameIds, gameRegistry } from './game-registry';

export default registeredRoomActorEntry(
  'space-room',
  JSON.stringify(gameIds),
  (now, seat) =>
    seatedSpaceModule(
      composeSpaceRoomModule(gameRegistry, {
        now,
        authority: false,
        random: () => {
          throw new LocalDecisionRequired(
            'random decisions require the local room'
          );
        },
      }),
      seat,
      now
    )
);
