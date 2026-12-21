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
  /** Paint the slot's surface only while visible feedback covers the roster. */
  active?: boolean | undefined;
}): JSX.Element {
  const slot = createScreenSlot(() => props.children);
  return (
    <div
      class={styles['confirmationSlot']}
      data-empty={slot.present() ? undefined : 'true'}
      data-active={
        slot.present() && props.active !== false ? 'true' : undefined
      }
      {...dataAttrs({ component: 'BattleshipConfirmationSlot' })}
    >
      {slot.content()}
    </div>
  );
}
