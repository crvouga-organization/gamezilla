import { createSteadyEffect } from '@platform/clock-client/steady';
import type { ChessBoardProps } from '@product/chess-board-shared/chess-board-types';
import { type Accessor, untrack } from 'solid-js';
import type { BoardController } from './chess-board-controller';
import type { BoardPointer } from './chess-board-pointer';
export function watchBoardInput(
  props: ChessBoardProps,
  parts: Pick<
    BoardController,
    'model' | 'orientation' | 'boardPx' | 'userShapes'
  > & {
    readonly hidden: Accessor<boolean>;
  },
  pointer: BoardPointer
): void {
  createSteadyEffect(
    () =>
      [
        parts.model.interaction().interactive,
        parts.model.game().position,
        parts.orientation(),
        parts.boardPx(),
        props.enableUserArrows === true,
        parts.hidden(),
        props.onUserMark ? props.fen : undefined,
        props.onUserMark ? props.fenSyncKey : undefined,
        props.onUserMark,
      ] as const,
    (current, prev) => {
      if (
        prev === undefined ||
        current.every((value, index) => value === prev[index])
      )
        return;
      pointer.cancelPress();
      parts.userShapes.abort();
    }
  );
  createSteadyEffect(
    () => props.onUserMark,
    (owner, previous) => {
      if (owner !== previous) untrack(parts.userShapes.clear);
    },
    { defer: true }
  );
}
