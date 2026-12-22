import { preloadSpaceRoomComposer } from './space-room-composer';
import { SPACE_SCREEN } from './space-screen-module';

export function preloadSpaceEntry(): void {
  void SPACE_SCREEN.load();
  void preloadSpaceRoomComposer();
}
