import type { JSX } from '@solidjs/web';
import styles from './puzzle-finish.module.css';

/** Presents the puzzle result and the available follow-up actions. */
export function PuzzleFinish(props: {
  flashing: boolean;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div
      class={styles['puzzle']}
      data-puzzle-flash={props.flashing ? 'true' : undefined}
    >
      {props.children}
    </div>
  );
}
