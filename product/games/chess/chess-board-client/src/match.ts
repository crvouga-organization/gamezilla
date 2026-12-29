import { deferredComponent } from '@platform/async-client/deferred-component';

async function loadPosition() {
  const board = await import('./position');
  board.prepareFigures();
  return board;
}

export const MatchPosition = deferredComponent(loadPosition, 'ChessPosition');

export function preloadMatchPosition() {
  return MatchPosition.preload();
}
