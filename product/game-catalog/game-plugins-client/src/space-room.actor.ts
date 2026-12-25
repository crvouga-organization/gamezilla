import { committedRoomActorEntry } from '@platform/room-client/room-actor';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import { gameIds, gameRegistry } from './game-registry';

export default committedRoomActorEntry(
  'space-room',
  JSON.stringify(gameIds),
  (now) =>
    composeSpaceRoomModule(gameRegistry, {
      now,
      authority: false,
      random: () => {
        throw new Error('committed room reduction cannot draw random values');
      },
    })
);
