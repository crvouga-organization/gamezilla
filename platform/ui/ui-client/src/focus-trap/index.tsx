import {
  createSteadyEffect,
  createSteadyRenderEffect,
} from '@platform/clock-client/steady';
import { pushEscapeDismissHandler } from '@platform/ui-shared/escape-dismiss-stack';
import {
  collectTabbable,
  nextTabStop,
} from '@platform/ui-shared/focus-trap-logic';
import type { JSX } from '@solidjs/web';
import { definePrimitive } from '@ui-sdk/core';
import { createParts } from '@ui-sdk/solid/primitive';
import { createMemo, flush, untrack } from 'solid-js';
import {
  cancelFocusWithin,
  focusedElement,
  useMoveFocusAfterPaint,
} from '../move-focus';

const focusDialog = definePrimitive({
  name: 'dialog',
  options: {
    active: 'boolean',
    onDismiss: 'callback',
  },
  state: (_options: { active: boolean; onDismiss?: () => void }) => ({
    open: true,
  }),
  api: (context) => ({
    setOpen(next: unknown) {
      if (next !== false) return;
      const options = context.options();
      if (!options.active || options.onDismiss === undefined) return;
      context.store.set({ open: false });
      options.onDismiss();
      flush();
      if (context.element('root')?.isConnected) {
        context.store.set({ open: true });
      }
    },
  }),
  agent: { actions: ['setOpen'] },
  slots: (slot) => ({
    root: slot({
      attrs: () => ({ role: 'dialog', 'data-open': '' }),
    }),
  }),
});

const { Root: FocusDialogHost } = createParts(focusDialog, { root: 'div' });

export type FocusTrapProps = {
  /** When true, trap Tab focus inside the subtree. */
  active: boolean;
  /** Move focus into the trap on activate. Default `true`. */
  autoFocus?: boolean | undefined;
  /** Restore focus to the prior element on deactivate. Default `true`. */
  returnFocus?: boolean | undefined;
  /** Escape while this trap is the innermost active overlay. */
  onEscape?: (() => void) | undefined;
  /** Accessible name for the dialog host. */
  label?: string | undefined;
  /** Id of the element naming the dialog (`aria-labelledby`, wins over `label`). */
  labelledBy?: string | undefined;
  children?: JSX.Element | undefined;
};

const COVER_HOST_CLASS = 'absolute inset-0 flex-1';

function focusInto(
  host: HTMLElement,
  moveFocus: ReturnType<typeof useMoveFocusAfterPaint>
): void {
  const focused = focusedElement(document);
  if (host.contains(focused) && focused !== host) return;
  const asked = host.querySelector('[autofocus]');
  if (asked instanceof HTMLElement) moveFocus(asked, { preventScroll: true });
  if (!host.contains(focusedElement(document)))
    moveFocus(host, { preventScroll: true });
}

function focusIsLeftBehind(host: HTMLElement): boolean {
  const focused = focusedElement(document);
  return (
    focused === null || focused === document.body || host.contains(focused)
  );
}

function useTrapLifecycle(props: FocusTrapProps, host: () => HTMLElement) {
  const active = createMemo(() => props.active);
  const moveFocus = useMoveFocusAfterPaint();
  let returnFocus = true;
  createSteadyRenderEffect(
    () => props.returnFocus ?? true,
    (value) => {
      returnFocus = value;
    }
  );
  createSteadyEffect(
    () => (active() ? untrack(() => props.autoFocus ?? true) : undefined),
    (autoFocus) => {
      if (autoFocus === undefined) return undefined;
      const el = host();
      const focused = focusedElement(document);
      const previous = focused instanceof HTMLElement ? focused : null;
      if (autoFocus) focusInto(el, moveFocus);

      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key !== 'Tab' || ev.defaultPrevented) return;
        const stops = collectTabbable(el);
        const target =
          stops.length === 0
            ? el
            : nextTabStop(
                stops,
                document.activeElement,
                ev.shiftKey ? 'backward' : 'forward'
              );
        if (target === null) return;
        ev.preventDefault();
        target.focus();
      };
      el.addEventListener('keydown', onKeyDown);
      return () => {
        el.removeEventListener('keydown', onKeyDown);
        if (returnFocus && focusIsLeftBehind(el))
          moveFocus(previous, { preventScroll: true });
        cancelFocusWithin(el);
      };
    }
  );

  createSteadyEffect(
    () => (active() ? props.onEscape : undefined),
    (onEscape) =>
      onEscape === undefined
        ? undefined
        : pushEscapeDismissHandler(onEscape, () => {
            try {
              return host().isConnected;
            } catch {
              return false;
            }
          })
  );
}

/**
 * DOM focus trap. Traps Tab within the subtree, moves focus in on activate,
 * restores it on deactivate, and dismisses via Escape (innermost trap wins)
 * when `onEscape` is set. The host exposes dialog semantics
 * (`role="dialog"`, `aria-modal`).
 */
export function FocusTrap(props: FocusTrapProps): JSX.Element {
  let hostEl: HTMLElement | undefined;
  const host = (): HTMLElement => {
    if (hostEl === undefined) throw new Error('FocusTrap host not mounted');
    return hostEl;
  };
  useTrapLifecycle(props, host);
  return (
    <FocusDialogHost
      active={props.active}
      onDismiss={() => props.onEscape?.()}
      class={`box outline-none ${COVER_HOST_CLASS}`}
      data-component="FocusTrap"
      ref={(el) => {
        hostEl = el;
      }}
      aria-modal="true"
      aria-label={props.label}
      aria-labelledby={props.labelledBy}
      tabindex={-1}
    >
      {props.children}
    </FocusDialogHost>
  );
}
