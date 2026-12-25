import { committedRoomActorEntry } from '@platform/room-client/room-actor';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';

export default committedRoomActorEntry(
  'space-room',
  JSON.stringify(GAME_DEFINITIONS.map((game) => game.id)),
  (now) =>
    composeSpaceRoomModule(GAME_DEFINITIONS, {
      now,
      authority: false,
      random: () => {
        throw new Error('committed room reduction cannot draw random values');
      },
    })
);
