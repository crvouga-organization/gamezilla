import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { BoardWorld } from './board-world';
export const beginArrowObservation = defineAction({
  name: 'beginArrowObservation',
  pool: false,
  act: (w: BoardWorld) => w.app.beginArrowObservation(),
});
