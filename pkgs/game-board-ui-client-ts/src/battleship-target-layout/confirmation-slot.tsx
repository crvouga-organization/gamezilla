import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import styles from './battleship-target-layout.module.css';

/**
 * Reserves the shot-confirmation row height under a whole board so
 * switching turns never shifts or resizes the grids. The row lies over the
 * fleet roster; `quiet` content (a hint read by assistive technology only)
 * leaves the roster showing through.
 */
export function BattleshipConfirmationSlot(props: {
  children: JSX.Element;
  quiet?: boolean | undefined;
}): JSX.Element {
  const slot = createScreenSlot(() => props.children);
  return (
    <div
      class={styles['confirmationSlot']}
      data-empty={slot.present() ? undefined : 'true'}
      data-quiet={props.quiet === true ? 'true' : undefined}
      {...dataAttrs({ component: 'BattleshipConfirmationSlot' })}
    >
      {slot.content()}
    </div>
  );
}
