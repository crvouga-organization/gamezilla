import { deferredModule } from '@platform/async-client/deferred-component';
import type { GameDefinition } from '@product/spaces-shared/game';
import type { SpaceRoomModule } from './space-module-context';

export const SPACE_ROOM_COMPOSER = deferredModule(
  () => import('@product/spaces-shared/load-game-plugins')
);

export const preloadSpaceRoomComposer = SPACE_ROOM_COMPOSER.load;

export function withGameRegistry(
  module: SpaceRoomModule,
  games: readonly GameDefinition[]
): SpaceRoomModule {
  return {
    ...module,
    gameRegistry: JSON.stringify(games.map((game) => game.id)),
  };
}
