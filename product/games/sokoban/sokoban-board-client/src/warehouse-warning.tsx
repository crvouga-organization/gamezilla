import { PuzzleGuidance } from '@product/game-ui-client/game-session-layout';
import type { JSX } from '@solidjs/web';
import styles from './warehouse-warning.module.css';

export function WarehouseWarning(props: {
  readonly kind: string;
  readonly message: JSX.Element;
  readonly children: JSX.Element;
  readonly fallback: JSX.Element;
}): JSX.Element {
  return (
    <PuzzleGuidance fallback={props.fallback}>
      <div
        class={styles['warning']}
        data-testid="sokoban-deadlock"
        data-kind={props.kind}
      >
        <div role="alert" class={styles['message']}>{props.message}</div>
        <div class={styles['actions']}>{props.children}</div>
      </div>
    </PuzzleGuidance>
  );
}
