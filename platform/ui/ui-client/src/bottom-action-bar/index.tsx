import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { dynamicComponent, For, Match, Switch } from 'solid-js';

import { Button } from '../button/index';
import type { ButtonIntent, ButtonVariant } from '../button-face';
import type { IconComponent } from '../create-icon/index';
import { useUiCue } from '../theme-context/index';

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

export type BottomActionBarActionItem = {
  type: 'action';
  id: string;
  label: JSX.Element;
  icon: IconComponent;
  onClick: () => void;
  disabled?: boolean | undefined;
  selected?: boolean | undefined;
  'aria-label'?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

export type BottomActionBarButtonItem = {
  type: 'button';
  id: string;
  title: JSX.Element;
  onClick: () => void;
  intent?: ButtonIntent | undefined;
  variant?: ButtonVariant | undefined;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  startIcon?: JSX.Element | undefined;
  endIcon?: JSX.Element | undefined;
  flex?: number | undefined;
  dataSet?: ComponentDataSet | undefined;
};

export type BottomActionBarItem =
  | BottomActionBarActionItem
  | BottomActionBarButtonItem;

export type BottomActionBarProps = {
  items: readonly BottomActionBarItem[];
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

const ICON_SIZE = 'lg';
const ICON_STROKE_WIDTH = 2.75;

/** Tab-style control: icon above short label, no filled chip. */
export function BottomActionBarAction(props: {
  item: BottomActionBarActionItem;
}): JSX.Element {
  const cue = useUiCue();
  const disabled = (): boolean => props.item.disabled === true;
  const selected = (): boolean => props.item.selected === true;
  const ItemIcon = dynamicComponent(() => props.item.icon);
  const iconColor = (): string => {
    if (selected()) return 'tint';
    return disabled() ? 'icon' : 'text';
  };
  const ariaLabel = (): string | undefined =>
    props.item['aria-label'] ??
    (typeof props.item.label === 'string' ? props.item.label : undefined);
  return (
    <SdkButton
      data-button-face=""
      class="clickable clickableTint flex-1 rounded-control items-center justify-center min-w-0 min-h-11 py-1"
      {...dataAttrs({
        component: 'BottomActionBarAction',
        ...props.item.dataSet,
      })}
      type="button"
      onClick={() => {
        cue('press-secondary');
        props.item.onClick();
      }}
      disabled={disabled()}
      aria-label={ariaLabel()}
      aria-pressed={ariaBoolean(props.item.selected)}
    >
      <ItemIcon
        size={ICON_SIZE}
        strokeWidth={ICON_STROKE_WIDTH}
        color={iconColor()}
      />
      <p
        data-button-label=""
        class={[
          'text textCaption controlLabel text-center w-full',
          {
            'text-tint': selected(),
            'text-text': !selected() && !disabled(),
            'text-text-secondary': !selected() && disabled(),
          },
        ]}
      >
        {props.item.label}
      </p>
    </SdkButton>
  );
}

/** Contained `Button` slot. */
export function BottomActionBarButton(props: {
  item: BottomActionBarButtonItem;
}): JSX.Element {
  return (
    <div
      class="box items-stretch justify-center min-w-0"
      data-component="BottomActionBarButton"
      style={{
        'flex-grow': props.item.flex ?? 1,
        'flex-shrink': 1,
        'flex-basis': '0',
      }}
    >
      <Button
        title={props.item.title}
        onClick={props.item.onClick}
        intent={props.item.intent ?? 'primary'}
        variant={props.item.variant ?? 'solid'}
        flex={1}
        disabled={props.item.disabled}
        loading={props.item.loading}
        startIcon={props.item.startIcon}
        endIcon={props.item.endIcon}
        dataSet={props.item.dataSet}
      />
    </div>
  );
}
