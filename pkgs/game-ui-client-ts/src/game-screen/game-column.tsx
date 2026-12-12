import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import styles from '../game-ui.module.css';
import componentStyles from './game-screen.module.css';

/** Gives a board workspace a full-width container for responsive controls. */
export function GameColumn(props: { children: JSX.Element }): JSX.Element {
  return (
    <div
      class={`${styles['column']} ${componentStyles['column']}`}
      data-game-column
      {...dataAttrs({ component: 'GameColumn' })}
    >
      {props.children}
    </div>
  );
}
