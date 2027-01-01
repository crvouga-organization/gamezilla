import { PuzzleGuidance } from '@product/game-ui-client/game-session-layout';
import type { JSX } from '@solidjs/web';
import styles from './warehouse-warning.module.css';

/** Announce a deadlock and give recovery actions a way to return focus to the board. */
export function WarehouseWarning(props: {
  readonly kind: string;
  readonly message: JSX.Element;
  readonly children: (focusBoard: () => void) => JSX.Element;
  readonly fallback: JSX.Element;
}): JSX.Element {
  let notice: HTMLDivElement | undefined;
  const focusBoard = () => {
    notice
      ?.closest('[data-game-board-stage]')
      ?.querySelector<HTMLElement>('[data-game-surface="sokoban"]')
      ?.focus({ preventScroll: true });
  };
  return (
    <PuzzleGuidance fallback={props.fallback}>
      <div
        ref={notice}
        class={styles['warning']}
        data-testid="sokoban-deadlock"
        data-kind={props.kind}
      >
        <div role="alert" class={styles['message']}>
          {props.message}
        </div>
        <div class={styles['actions']}>{props.children(focusBoard)}</div>
      </div>
    </PuzzleGuidance>
  );
}
