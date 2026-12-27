import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { BoardWorld } from './board-world';

function currentBoard({ app }: BoardWorld): string {
  return JSON.stringify({
    mounted: app.root.isConnected,
    position: app.closed() ? null : app.probe().fen,
    arrivals: app.motion.activePieces(),
    moves: app.moveDetails().length,
  });
}

export const finishEarlierAnimation = defineAction({
  name: 'finishEarlierAnimation',
  enabled: (w: BoardWorld) => w.app.motion.hasEarlierCompletion(),
  act: (w: BoardWorld) => {
    const before = currentBoard(w);
    w.app.motion.finishEarlier();
    const after = currentBoard(w);
    if (before !== after)
      w.changedByEarlierArrival = `${before} became ${after}`;
  },
});
export const readEarlierCompletion = (w: BoardWorld) =>
  w.app.motion.hasEarlierCompletion();
export const readCurrentArrivals = (w: BoardWorld) =>
  w.app.motion.activePieces();

export const lifecycleActions = [finishEarlierAnimation];
