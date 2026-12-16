import type { JSX } from '@solidjs/web';
import { children, dynamicComponent, Show } from 'solid-js';
import type { ButtonPhase } from '../button-face';
import type { IconComponent } from '../create-icon/index';
import { iconPixels } from '../create-icon/index';
import { Spinner } from '../spinner/index';

export type ButtonSize = 'sm' | 'md' | 'lg';

export type ButtonSizeSpec = {
  minHeight: number;
  iconSize: number;
  iconStrokeWidth: number;
  gapClass: string;
  slotClass: string;
};

export const BUTTON_SIZES: Record<ButtonSize, ButtonSizeSpec> = {
  sm: {
    minHeight: 32,
    iconSize: 16,
    iconStrokeWidth: 2,
    gapClass: 'gap-1',
    slotClass: 'h-4',
  },
  md: {
    minHeight: 44,
    iconSize: 20,
    iconStrokeWidth: 2,
    gapClass: 'gap-2',
    slotClass: 'h-5',
  },
  lg: {
    minHeight: 52,
    iconSize: 20,
    iconStrokeWidth: 2,
    gapClass: 'gap-2',
    slotClass: 'h-5',
  },
};

export type ButtonLabels = {
  title: JSX.Element;
  loadingLabel?: JSX.Element | undefined;
};

export type ButtonContentProps = {
  labels: ButtonLabels;
  phase: ButtonPhase;
  size: ButtonSizeSpec;
  /** Sized leading icon (preferred over `startIcon`). */
  icon?: IconComponent | undefined;
  startIcon?: JSX.Element | undefined;
  endIcon?: JSX.Element | undefined;
};

export function coalesceButtonLabel(
  label: JSX.Element | undefined,
  fallback: JSX.Element
): JSX.Element {
  if (label === undefined || label === null) return fallback;
  if (typeof label === 'string' && label.trim() === '') return fallback;
  return label;
}

const FACE = 'box max-w-full min-w-0 flex-row items-center justify-center';

export function ButtonLabelText(props: { label: JSX.Element }): JSX.Element {
  return <p class="text textLabel controlLabel text-center">{props.label}</p>;
}

function IconSlot(props: { size: ButtonSizeSpec; children: JSX.Element }) {
  return (
    <div class={`box items-center justify-center ${props.size.slotClass}`}>
      {props.children}
    </div>
  );
}

function SizedLeadingIcon(props: ButtonContentProps): JSX.Element {
  const LeadingIcon = dynamicComponent(() => props.icon);
  return (
    <Show when={props.icon}>
      <IconSlot size={props.size}>
        <LeadingIcon
          size={iconPixels(props.size.iconSize)}
          strokeWidth={props.size.iconStrokeWidth}
        />
      </IconSlot>
    </Show>
  );
}

function ButtonIdleContent(props: ButtonContentProps): JSX.Element {
  const hasLeading = (): boolean =>
    props.icon !== undefined || props.startIcon !== undefined;
  const hasTrailing = (): boolean => props.endIcon !== undefined;
  return (
    <div
      class={[
        FACE,
        props.size.gapClass,
        { 'opacity-0 pointer-events-none': props.phase === 'loading' },
      ]}
      aria-hidden={
        props.phase === 'loading' && props.labels.loadingLabel != null
          ? 'true'
          : undefined
      }
    >
      <Show when={hasLeading()}>
        <SizedLeadingIcon {...props} />
        <Show when={props.startIcon !== undefined}>
          <IconSlot size={props.size}>{props.startIcon}</IconSlot>
        </Show>
      </Show>
      <ButtonLabelText label={props.labels.title} />
      <Show when={hasTrailing()}>
        <IconSlot size={props.size}>{props.endIcon}</IconSlot>
      </Show>
    </div>
  );
}

function reserveText(label: JSX.Element): string | undefined {
  return typeof label === 'string' ? label : undefined;
}

/**
 * Both rows occupy the same grid cell from the first paint. The same CSS
 * lays out the active and reserved rows, even when a toolbar stacks icons.
 * A spinner without a label keeps the idle row as the accessible name.
 */
export function ButtonContent(props: ButtonContentProps): JSX.Element {
  const pending = () => props.phase === 'loading';
  const label = children(() => props.labels.loadingLabel);
  const reserve = () => (pending() ? undefined : reserveText(label()));
  return (
    <span
      class={[
        'flex-auto min-w-0 items-center justify-center',
        props.labels.loadingLabel == null ? 'box' : 'controlFaces',
      ]}
    >
      <ButtonIdleContent {...props} />
      <Show
        when={label() != null}
        fallback={
          <Show when={pending()}>
            <span class="box absolute inset-0 items-center justify-center pointer-events-none">
              <Spinner decorative color="current" size="sm" />
            </span>
          </Show>
        }
      >
        <div
          class={[FACE, props.size.gapClass, { invisible: !pending() }]}
          aria-hidden={pending() ? undefined : 'true'}
        >
          <span class="box size-4">
            <Show when={pending()}>
              <Spinner decorative color="current" size="sm" />
            </Show>
          </span>
          <p
            class={[
              'text textLabel controlLabel text-center',
              { controlReserve: !pending() },
            ]}
            data-reserve={reserve()}
          >
            {reserve() === undefined ? label() : null}
          </p>
        </div>
      </Show>
    </span>
  );
}

/** Reserve both dimensions. Plain strings stay out of textContent and accessible names. */
export function LabelReserve(props: { label: JSX.Element }): JSX.Element {
  const content = children(() => props.label);
  return (
    <Show when={content()}>
      {(label) => (
        <span
          class="controlReserve controlLabel"
          data-reserve={reserveText(label())}
          aria-hidden="true"
        >
          {typeof label() === 'string' ? null : label()}
        </span>
      )}
    </Show>
  );
}
