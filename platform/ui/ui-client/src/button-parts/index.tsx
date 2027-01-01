import { createSteadyEffect } from '@platform/clock-client/steady';
import { controlSize } from '@platform/ui-shared/sizes';
import type { JSX } from '@solidjs/web';
import { Button as LibraryButton } from '@ui-sdk/solid/button';
import {
  type ComponentProps,
  children,
  createSignal,
  dynamicComponent,
  Show,
} from 'solid-js';
import type { ButtonPhase } from '../button-face';
import type { IconComponent } from '../create-icon/index';
import { iconPixels } from '../create-icon/index';
import { observeElementResize } from '../observe-element-resize';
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
    minHeight: controlSize.sm,
    iconSize: 16,
    iconStrokeWidth: 2,
    gapClass: 'gap-1',
    slotClass: 'h-4',
  },
  md: {
    minHeight: controlSize.md,
    iconSize: 20,
    iconStrokeWidth: 2,
    gapClass: 'gap-2',
    slotClass: 'h-5',
  },
  lg: {
    minHeight: controlSize.lg,
    iconSize: 24,
    iconStrokeWidth: 2.5,
    gapClass: 'gap-2',
    slotClass: 'h-6',
  },
};

type ButtonLabels = {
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

function coalesceButtonLabel(
  label: JSX.Element | undefined,
  fallback: JSX.Element
): JSX.Element {
  if (label === undefined || label === null) return fallback;
  if (typeof label === 'string' && label.trim() === '') return fallback;
  return label;
}

const FACE = 'box max-w-full min-w-0 flex-row items-center justify-center';

function ButtonLabelText(props: { label: JSX.Element }): JSX.Element {
  return (
    <p data-button-label="" class="text textLabel controlLabel text-center">
      {props.label}
    </p>
  );
}

function IconSlot(props: { size: ButtonSizeSpec; children: JSX.Element }) {
  return (
    <div
      data-button-icon=""
      class={`box items-center justify-center ${props.size.slotClass}`}
    >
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

function ButtonIdleContent(
  props: ButtonContentProps & { hideLabel: boolean }
): JSX.Element {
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
      data-button-face=""
      aria-hidden={props.hideLabel ? 'true' : undefined}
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

function labelFits(face: HTMLElement): boolean {
  const mark = face.firstElementChild;
  const label = face.lastElementChild;
  if (!(mark instanceof HTMLElement) || !(label instanceof HTMLElement))
    return true;
  const gap = Number.parseFloat(getComputedStyle(face).columnGap) || 0;
  return mark.offsetWidth + gap + label.scrollWidth <= face.clientWidth + 0.5;
}

function BusyFace(props: {
  label: JSX.Element;
  size: ButtonSizeSpec;
}): JSX.Element {
  const [face, setFace] = createSignal<HTMLElement>();
  const [fits, setFits] = createSignal(true);
  createSteadyEffect(face, (element) => {
    if (element === undefined) return undefined;
    const read = (): void => {
      setFits(labelFits(element));
    };
    read();
    return observeElementResize(element, read);
  });
  return (
    <span
      ref={setFace}
      class={`busyFace text textLabel ${props.size.gapClass}`}
    >
      <span>
        <Spinner decorative color="current" size="sm" />
      </span>
      <span class={fits() ? undefined : 'sr-only'}>{props.label}</span>
    </span>
  );
}

/**
 * Both faces occupy the idle face's footprint from the first paint, so the
 * button never changes size when work starts. A spinner without a label
 * keeps the idle row as the accessible name.
 */
export function ButtonContent(props: ButtonContentProps): JSX.Element {
  const pending = () => props.phase === 'loading';
  const loadingLabel = children(() => props.labels.loadingLabel);
  const label = () => coalesceButtonLabel(loadingLabel(), null);
  return (
    <span class="box flex-auto min-w-0 items-center justify-center">
      <ButtonIdleContent {...props} hideLabel={pending() && label() != null} />
      <Show when={pending()}>
        <Show
          when={label() != null}
          fallback={
            <span class="box absolute inset-0 items-center justify-center pointer-events-none">
              <Spinner decorative color="current" size="sm" />
            </span>
          }
        >
          <BusyFace label={label()} size={props.size} />
        </Show>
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

type LibraryButtonProps = ComponentProps<typeof LibraryButton>;

type Press = Exclude<
  LibraryButtonProps['onClick'],
  readonly unknown[] | { 0: unknown } | undefined
>;

export type SdkButtonProps = Omit<LibraryButtonProps, 'onClick'> & {
  readonly onClick?: Press | undefined;
};

export function raise(error: unknown): void {
  queueMicrotask(() => {
    throw error;
  });
}

/**
 * The library's button keeps an error of its action to itself, so a press that
 * fails looks like a dead button and nobody hears of it. This one raises the
 * error as an uncaught one instead: crash reports and tests see it, once.
 */
export function SdkButton(props: SdkButtonProps): JSX.Element {
  const press: Press = (event, details) => {
    try {
      const running = props.onClick?.(event, details);
      return running instanceof Promise ? running.catch(raise) : running;
    } catch (error) {
      raise(error);
      return undefined;
    }
  };
  return <LibraryButton {...props} onClick={press} />;
}
