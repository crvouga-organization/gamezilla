import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';

export const SPACE_ROOM_COMPOSER = deferredModule(
  () => import('@libs/spaces-shared-ts/load-game-plugins')
);

export const preloadSpaceRoomComposer = SPACE_ROOM_COMPOSER.load;
