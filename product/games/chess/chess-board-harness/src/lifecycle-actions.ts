import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { BoardWorld } from './board-world';

export const finishEarlierAnimation = defineAction({
  name: 'finishEarlierAnimation',
  pool: false,
  act: (w: BoardWorld) => {
    w.app.motion.finishEarlier();
  },
});
export const readEarlierCompletion = (w: BoardWorld) =>
  w.app.motion.hasEarlierCompletion();
export const readCurrentArrivals = (w: BoardWorld) =>
  w.app.motion.activePieces();

export const lifecycleActions = [finishEarlierAnimation];
