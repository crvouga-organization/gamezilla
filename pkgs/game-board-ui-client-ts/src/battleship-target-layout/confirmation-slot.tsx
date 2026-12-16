import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import styles from './battleship-target-layout.module.css';

/**
 * Reserves the shot-confirmation row height under a whole board so
 * switching turns never shifts or resizes the grids.
 */
export function BattleshipConfirmationSlot(props: {
  children: JSX.Element;
}): JSX.Element {
  const slot = createScreenSlot(() => props.children);
  return (
    <div
      class={styles['confirmationSlot']}
      data-empty={slot.present() ? undefined : 'true'}
      {...dataAttrs({ component: 'BattleshipConfirmationSlot' })}
    >
      {slot.content()}
    </div>
  );
}
