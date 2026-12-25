import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

export const MatchPosition = deferredComponent(
  () => import('./position'),
  'ChessPosition'
);

export function preloadMatchPosition() {
  return MatchPosition.preload();
}
