import { deferredComponent } from '@platform/async-client/deferred-component';

export { FinalPosition } from '@product/game-ui-client/game-menu-screen';

export const MatchPosition = deferredComponent(
  () => import('./position'),
  'ChessPosition'
);

export async function preloadMatchPosition(): Promise<void> {
  await Promise.all([
    MatchPosition.preload(),
    ChessAppearancePreview.preload(),
  ]);
  const { openFigures } = await import('./position');
  openFigures();
}

export const ChessAppearancePreview = deferredComponent(
  () => import('./chess-board/appearance-preview'),
  'ChessAppearancePreview'
);
