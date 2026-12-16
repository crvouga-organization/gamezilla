import {
  type ComponentDataSet,
  dataAttrs,
} from '@pkgs/ui-root-shared-ts/component-id';
import { dynamic, type JSX } from '@solidjs/web';
import styles from './bar-surface.module.css';

export type BarProps = {
  /** The landmark the bar is. */
  as?: 'header' | 'nav' | 'div' | undefined;
  /** Names a `nav` landmark. */
  label?: string | undefined;
  children: JSX.Element;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `Bar` -- one row across the top or the bottom of the app, at the bar
 * height. It is flat: its controls sit straight on the page, with no
 * surface, edge or shadow of its own. `AppBar`, `SpaceBar` and
 * `BottomTabBar` are made of it.
 *
 * @example
 * ```tsx
 * <Bar as="header">…</Bar>
 * ```
 */
export function Bar(props: BarProps): JSX.Element {
  const Host = dynamic(() => props.as ?? 'div');
  return (
    <Host
      class={styles['bar']}
      data-bar=""
      aria-label={props.label}
      {...dataAttrs({ component: 'Bar', ...props.dataSet })}
    >
      {props.children}
    </Host>
  );
}
