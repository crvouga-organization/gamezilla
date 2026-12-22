import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

export const LessonBattleBoard = deferredComponent(
  () => import('./battleship-board'),
  'BattleshipBoard'
);

export const LessonFleetBoard = deferredComponent(
  () => import('./battleship-setup-board'),
  'BattleshipSetupBoard'
);

export function loadLessonBoards(): void {
  void Promise.allSettled([
    LessonBattleBoard.preload(),
    LessonFleetBoard.preload(),
  ]);
}
