import { deferredModule } from '@platform/async-client/deferred-component';
import { preloadGamesBootstrapRuntime } from './deferred-games-provider';
import { preloadSpaceRoomComposer } from './space-room-composer';
import { preloadStartSpaceMutation } from './use-start-space';

export const SPACE_SCREEN = deferredModule(() => import('./space'));

export function preloadSpaceEntry(): Promise<void> {
  return Promise.allSettled([
    SPACE_SCREEN.load(),
    preloadSpaceRoomComposer(),
    preloadGamesBootstrapRuntime(),
    preloadStartSpaceMutation(),
  ]).then(() => undefined);
}
