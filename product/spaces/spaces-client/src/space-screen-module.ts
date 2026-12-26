import { deferredModule } from '@platform/async-client/deferred-component';
import { loadGamePictures } from '@product/collab-ui-client/game-picture';
import { prefetchAvatarStyles } from '@product/profile-client/avatar-style';
import { preloadGamesBootstrapRuntime } from './deferred-games-provider';
import { preloadSpaceRoomComposer } from './space-room-composer';
import { preloadStartSpaceMutation } from './use-start-space';

export const SPACE_SCREEN = deferredModule(() => import('./space'));

export function preloadSpaceEntry(): Promise<void> {
  return Promise.allSettled([
    SPACE_SCREEN.load(),
    preloadSpaceRoomComposer(),
    preloadGamesBootstrapRuntime(),
    loadGamePictures(),
    prefetchAvatarStyles(),
    preloadStartSpaceMutation(),
  ]).then(() => undefined);
}
