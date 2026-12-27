import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { dynamicComponent } from 'solid-js';
import { Button } from '../button/index';
import type { ButtonIntent, ButtonVariant } from '../button-face';
import type { IconComponent } from '../create-icon/index';
import { useUiCue } from '../theme-context/index';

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
