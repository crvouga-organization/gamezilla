import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import { preloadSpaceRoomComposer } from './space-room-composer';

export const SPACE_SCREEN = deferredModule(() => import('./space'));

export function preloadSpaceEntry(): void {
  void SPACE_SCREEN.load();
  void preloadSpaceRoomComposer();
}
