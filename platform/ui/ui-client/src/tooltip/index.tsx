import { useOptionalTimers } from '@platform/clock-client/solid';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import {
  claimActiveTooltip,
  releaseActiveTooltip,
} from '@platform/ui-shared/tooltip-coordinator';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import { FloatingTooltip } from '../floating-tooltip/index';
import { canHover } from '../media-query';
import styles from './tooltip.module.css';

export type TooltipPlacement =
  | 'left'
  | 'top'
  | 'bottom'
  | 'top-start'
  | 'top-end'
  | 'bottom-start'
  | 'bottom-end';

export type TooltipProps = {
  /** Show a short update without moving focus, even on touch screens. */
  callout?: { readonly text: string } | undefined;
  label: JSX.Element;
  children: JSX.Element;
  /** Where the label goes when there is room. Defaults to centered `bottom`. */
  placement?: TooltipPlacement | undefined;
  /**
   * When true, keyboard `:focus-visible` also shows the bubble. Defaults to
   * true for standalone tooltips; IconButton hover-mode passes false.
   */
  enableFocus?: boolean | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

export type TooltipController = {
  show: () => void;
  hide: () => void;
  id: string;
  visible: () => boolean;
};

const TooltipContext = createContext<TooltipController | null>(null);

export function useTooltipTrigger(): TooltipController | null {
  return useContext(TooltipContext);
}

function dismissOnEscape(
  event: KeyboardEvent,
  controller: TooltipController,
  anchor: HTMLElement | undefined
): void {
  if (event.key === 'Escape' && controller.visible()) {
    if (anchor && event.composedPath().includes(anchor))
      event.stopPropagation();
    controller.hide();
  }
}

function useTooltipEvents(props: {
  controller: TooltipController;
  enableFocus: boolean | undefined;
}) {
  const { show, hide } = untrack(() => props.controller);
  const events = new AbortController();
  onCleanup(() => events.abort());
  const options = { signal: events.signal, passive: true };
  const enter = () => {
    if (canHover()) show();
  };
  const focus = (event: FocusEvent) => {
    if (props.enableFocus === false) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.matches(':focus-visible'))
      show();
  };
  const blur = () => {
    if (props.enableFocus !== false) hide();
  };
  return (element: HTMLElement) => {
    element.addEventListener('mouseenter', enter, options);
    element.addEventListener('mouseleave', hide, options);
    element.addEventListener('focusin', focus, options);
    element.addEventListener('focusout', blur, options);
  };
}

function TooltipAnchor(props: {
  controller: TooltipController;
  enableFocus: boolean | undefined;
  placement: () => TooltipPlacement;
  label: JSX.Element;
  dataSet: ComponentDataSet | undefined;
  children: JSX.Element;
}): JSX.Element {
  let anchor: HTMLDivElement | undefined;
  const observe = useTooltipEvents(props);
  return (
    <div
      role="group"
      aria-describedby={props.controller.id}
      ref={(element) => {
        anchor = element;
        observe(element);
      }}
      aria-label={typeof props.label === 'string' ? props.label : undefined}
      class={['box', { [styles['anchor'] ?? '']: true }]}
    >
      {props.children}
      <TooltipSlot
        controller={props.controller}
        placement={props.placement}
        label={props.label}
        dataSet={props.dataSet}
        anchor={() => anchor}
      />
    </div>
  );
}

function TooltipSlot(props: {
  controller: TooltipController;
  placement: () => TooltipPlacement;
  label: JSX.Element;
  dataSet: ComponentDataSet | undefined;
  anchor: () => HTMLElement | undefined;
}): JSX.Element {
  return (
    <FloatingTooltip
      anchor={props.anchor}
      visible={props.controller.visible}
      placement={props.placement}
    >
      <TooltipBubble
        anchor={props.anchor}
        controller={props.controller}
        label={props.label}
        dataSet={props.dataSet}
      />
    </FloatingTooltip>
  );
}

function TooltipBubble(props: {
  anchor: () => HTMLElement | undefined;
  controller: TooltipController;
  label: JSX.Element;
  dataSet: ComponentDataSet | undefined;
}) {
  let bubble: HTMLDivElement | undefined;
  createEffect(
    () => (props.controller.visible() ? props.controller : null),
    (controller) => {
      if (!controller || !bubble) return undefined;
      const owner = bubble.ownerDocument;
      const dismiss = (event: KeyboardEvent) =>
        dismissOnEscape(event, controller, props.anchor());
      const { hide } = controller;
      owner.addEventListener('keydown', dismiss, true);
      owner.addEventListener('pointerdown', hide, true);
      return () => {
        owner.removeEventListener('keydown', dismiss, true);
        owner.removeEventListener('pointerdown', hide, true);
      };
    }
  );
  return (
    <div
      ref={bubble}
      class={[
        'box bg-surface-overlay border border-border shadow-float rounded-md w-max max-w-60',
        {
          [styles['point'] ?? '']: true,
          [styles['floating'] ?? '']: true,
          [styles['open'] ?? '']: props.controller.visible(),
        },
      ]}
      {...dataAttrs({ component: 'Tooltip', ...props.dataSet })}
      id={props.controller.id}
      role="tooltip"
      aria-hidden={props.controller.visible() ? undefined : 'true'}
    >
      <p class="text textCaption line-clamp-2 text-text text-center">
        {props.label}
      </p>
    </div>
  );
}

/**
 * `Tooltip` -- lightweight label popup for icon affordances.
 *
 * Shows on pointer hover on fine pointers and on keyboard
 * focus of the wrapped control (any device). The bubble stays mounted while
 * hidden so `aria-describedby` on the control always resolves. It is drawn
 * outside the page's own boxes, so no scroll area or dialog can cut it off,
 * and `placement` gives way when the label would leave the screen.
 * Controls inside read {@link useTooltipTrigger} for `show` / `hide` / `id`.
 *
 * The bubble floats above content like a menu: the `surface-overlay` fill,
 * a pointer, rounded corners and `shadow-float`, with a `textCaption`
 * label in full text color, at most 240px wide and two lines. It fades in
 * over 150ms; reduced motion shows it at once.
 */
export function Tooltip(props: TooltipProps): JSX.Element {
  const id = `ui-tooltip-${createUniqueId()}`;
  const [visible, setVisible] = createSignal(false);
  const [message, setMessage] = createSignal<string>();
  const timers = useOptionalTimers();

  const dismiss = (): void => {
    setVisible(false);
    setMessage(undefined);
  };
  const hide = (): void => {
    dismiss();
    releaseActiveTooltip(dismiss);
  };
  const show = (): void => {
    claimActiveTooltip(dismiss);
    setVisible(true);
  };
  const callout = createMemo(() => props.callout);
  createEffect(callout, (update) => {
    if (!update) {
      if (untrack(message)) hide();
      return undefined;
    }
    show();
    setMessage(update.text);
    if (!timers) return undefined;
    const timeout = timers.setTimeout(() => {
      if (untrack(message)) hide();
    }, 3600);
    return () => timers.clearTimeout(timeout);
  });
  onCleanup(() => releaseActiveTooltip(dismiss));

  const controller: TooltipController = { show, hide, id, visible };
  const placement = (): TooltipPlacement => props.placement ?? 'bottom';

  return (
    <TooltipContext value={controller}>
      <TooltipAnchor
        controller={controller}
        enableFocus={props.enableFocus}
        placement={placement}
        label={message() ?? props.label}
        dataSet={props.dataSet}
      >
        {props.children}
      </TooltipAnchor>
    </TooltipContext>
  );
}
