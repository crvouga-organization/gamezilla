import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { iconSize } from '@platform/ui-shared/sizes';
import type { JSX } from '@solidjs/web';
import { dynamicComponent } from 'solid-js';
import type { IconComponent } from '../create-icon/index';
import { iconPixels } from '../create-icon/index';
import styles from './state-block.module.css';

export type StateBlockVariant = 'fill' | 'compact';

export type StateBlockAlign = 'center' | 'start';

type StateBlockTone = 'neutral' | 'destructive' | 'success';

export type StateBlockProps = {
  variant?: StateBlockVariant | undefined;
  /** Defaults to `center`. */
  align?: StateBlockAlign | undefined;
  /**
   * Start at the top instead of the middle, so the icon and title stay put
   * while the words and actions under them come and go with the state.
   */
  anchored?: boolean | undefined;
  children: JSX.Element;
  /** ARIA role for the block (`status`, `alert`, …). */
  role?: 'status' | 'alert' | 'region' | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `StateBlock` -- layout primitive shared by `LoadingState`, `EmptyState`,
 * `ErrorState`, and `SuccessState`.
 *
 * A centered column on the 4px grid: an optional {@link StateBlockIcon} disc,
 * the title, the body at a readable measure, then the action. Two density
 * variants:
 *   - `'fill'`    -> grows to fill the parent and centers vertically; when
 *                    the parent is too short it scrolls, so no part of the
 *                    state, its action included, is ever out of reach. Used
 *                    for full-screen states (Suspense fallback, empty list
 *                    page).
 *   - `'compact'` -> intrinsic height with tighter padding. Used inline as a
 *                    card or inside a scrolled section.
 *
 * Exported so sub teams can compose custom statuses with the same layout
 * contract (e.g. a payment-failed card with a custom icon set).
 */
export function StateBlock(props: StateBlockProps): JSX.Element {
  const isFill = (): boolean => (props.variant ?? 'fill') === 'fill';
  const centered = (): boolean => (props.align ?? 'center') === 'center';
  const centeredFill = (): boolean => isFill() && centered();
  return (
    <div
      class={[
        'box w-full',
        {
          'items-center px-4': centered(),
          'justify-center': centered() && props.anchored !== true && !isFill(),
          'items-start justify-start': !centered(),
          'flex-1 min-h-0 overflow-y-auto py-8': centeredFill(),
          'py-4': !centeredFill(),
        },
      ]}
      {...dataAttrs({
        component: 'StateBlock',
        variant: props.variant ?? 'fill',
        align: props.align ?? 'center',
        ...props.dataSet,
      })}
      role={props.role}
    >
      <div
        class={[
          'box w-full max-w-ui-prose gap-2',
          {
            [styles['message'] ?? '']: centeredFill(),
            'my-auto': centeredFill() && props.anchored !== true,
            'items-center justify-center text-center': centered(),
            'items-start text-left': !centered(),
          },
        ]}
      >
        {props.children}
      </div>
    </div>
  );
}

const TONE_COLOR: Record<StateBlockTone, string> = {
  neutral: 'textSecondary',
  destructive: 'destructive',
  success: 'success',
};

const DISC_STROKE_WIDTH = 1.5;

export type StateBlockIconProps = {
  icon: IconComponent;
  variant?: StateBlockVariant | undefined;
  tone?: StateBlockTone | undefined;
};

/**
 * Illustrations fill the 80px or 48px slot. System glyphs sit inside a hairline disc.
 */
export function StateBlockIcon(props: StateBlockIconProps): JSX.Element {
  const isFill = (): boolean => (props.variant ?? 'fill') === 'fill';
  const Icon = dynamicComponent(() => props.icon);
  return (
    <div
      class={[
        styles['icon'],
        'box shrink-0 items-center justify-center',
        { 'size-20 mb-2': isFill(), 'size-12 mb-1': !isFill() },
      ]}
      data-component="StateBlockIcon"
      data-tone={props.tone ?? 'neutral'}
    >
      <Icon
        size={iconPixels(isFill() ? iconSize['2xl'] : iconSize.xl)}
        strokeWidth={DISC_STROKE_WIDTH}
        color={TONE_COLOR[props.tone ?? 'neutral']}
      />
    </div>
  );
}

/** The action row under a state's copy, a step below the body. */
export function StateBlockActions(props: {
  children: JSX.Element;
  /** Follows the block's {@link StateBlockAlign}. Defaults to `center`. */
  align?: StateBlockAlign | undefined;
}): JSX.Element {
  return (
    <div
      class={[
        'box mt-2 flex-row flex-wrap items-center gap-2',
        {
          'justify-center': (props.align ?? 'center') === 'center',
          'justify-start': props.align === 'start',
        },
      ]}
    >
      {props.children}
    </div>
  );
}
