import { deferredModule } from '@platform/async-client/deferred-component';

export const SPACE_ROOM_COMPOSER = deferredModule(
  () => import('@product/spaces-shared/load-game-plugins')
);

export const preloadSpaceRoomComposer = SPACE_ROOM_COMPOSER.load;
