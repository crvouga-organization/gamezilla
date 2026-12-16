import { button } from '@ui-sdk/core/button';
import { bind } from '@ui-sdk/core/renderer';
import { createUniqueId, onCleanup } from 'solid-js';

/** Expose each native cell to UI agents. Solid already handles its events. */
export function createCellButtonRef(): (element: HTMLButtonElement) => void {
  const control = button({ id: createUniqueId(), type: 'button' });
  let detach: (() => void) | undefined;
  onCleanup(() => {
    detach?.();
    control.destroy();
  });
  return (element) => {
    detach?.();
    detach = bind(control.part('root'), element, {
      by: 'framework',
      attaches: 'all',
    });
  };
}
