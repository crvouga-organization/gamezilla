import { deferredComponent } from '@platform/async-client/deferred-component';

export const MatchPosition = deferredComponent(
  () => import('./position'),
  'ChessPosition'
);

export function preloadMatchPosition() {
  return MatchPosition.preload();
}
