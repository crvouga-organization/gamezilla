import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { For, Match, Switch } from 'solid-js';
import {
  BottomActionBarAction,
  BottomActionBarButton,
  type BottomActionBarItem,
  type BottomActionBarProps,
} from '../bottom-action-bar-parts/index';

import styles from './bottom-action-bar.module.css';

/** Composable counterpart to the item API. Keep the buttons mounted while
 * their owner measures overflow or switches between a dock and a dialog. */
export function BottomActionRow(props: {
  children: JSX.Element;
  ref?: ((row: HTMLDivElement) => void) | undefined;
  presentation?: 'bar' | 'dialog' | undefined;
  dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div
      ref={props.ref}
      class={props.presentation === 'dialog' ? undefined : styles['row']}
      {...dataAttrs({ component: 'BottomActionRow', ...props.dataSet })}
    >
      {props.children}
    </div>
  );
}

const BOTTOM_ACTION_BAR_MIN_HEIGHT = 56;

function BottomActionBarSlot(props: {
  item: BottomActionBarItem;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.item.type === 'action' ? props.item : undefined}>
        {(item) => <BottomActionBarAction item={item()} />}
      </Match>
      <Match when={props.item.type === 'button' ? props.item : undefined}>
        {(item) => <BottomActionBarButton item={item()} />}
      </Match>
    </Switch>
  );
}

/**
 * `BottomActionBar` -- chess.com-style play chrome for game screens.
 *
 * Equal-flex row that mixes labeled icon-tab actions with solid contained
 * buttons. Distinct from top `ActionBar` (icon overflow chrome). Transparent
 * chrome — no surface fill or hairline (page background shows through).
 */
export function BottomActionBar(props: BottomActionBarProps): JSX.Element {
  return (
    <div
      class={`box flex-row items-center self-stretch gap-2 px-3 ${styles['bar']}`}
      {...dataAttrs({ component: 'BottomActionBar', ...props.dataSet })}
      style={{ 'min-height': `${BOTTOM_ACTION_BAR_MIN_HEIGHT}px` }}
    >
      <For each={props.items}>
        {(item) => <BottomActionBarSlot item={item} />}
      </For>
    </div>
  );
}
