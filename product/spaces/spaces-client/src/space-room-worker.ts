import {
  LocalDecisionRequired,
  registeredRoomActorEntry,
} from '@platform/room-client/room-actor';
import type { GameDefinition } from '@product/spaces-shared/game';
import { composeSpaceRoomModule } from '@product/spaces-shared/load-game-plugins';
import { seatedSpaceModule } from './seated-space-module';

export function spaceRoomActorEntry(games: readonly GameDefinition[]) {
  return registeredRoomActorEntry(
    'space-room',
    JSON.stringify(games.map((game) => game.id)),
    (now, seat) =>
      seatedSpaceModule(
        composeSpaceRoomModule(games, {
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
}
