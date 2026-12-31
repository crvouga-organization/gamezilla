import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  Show,
  useContext,
} from 'solid-js';
import { Button } from '../button/index';
import { Notice, type NoticeTone } from '../notice/index';
import type { UiCueChoice } from '../theme-context/index';
import { ToastStack } from '../toast-stack/index';

export const TOAST_DURATION_MS = 5000;

type ToastTone = Extract<NoticeTone, 'success' | 'error' | 'info'>;

type ToastRetry = {
  readonly label?: JSX.Element | undefined;
  readonly onClick: () => void;
};

type ToastOptions = {
  readonly reason?: string | undefined;
  readonly retry?: ToastRetry | undefined;
  readonly cue?: UiCueChoice | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type ToastDismiss = () => void;

type Say = (message: JSX.Element, options?: ToastOptions) => ToastDismiss;

export type Toaster = {
  readonly success: Say;
  readonly error: Say;
  readonly info: Say;
};

type Toast = {
  readonly id: number;
  readonly tone: ToastTone;
  readonly message: JSX.Element;
  readonly options: ToastOptions;
};

const NOTHING_TO_SAY: Toaster = {
  success: () => () => undefined,
  error: () => () => undefined,
  info: () => () => undefined,
};

const ToasterContext = createContext<Toaster | null>(null);

export function useToast(): Toaster {
  return useContext(ToasterContext) ?? NOTHING_TO_SAY;
}

function ToastBody(props: {
  readonly toast: Toast;
  readonly onDismiss: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const retry = (): ToastRetry | undefined => props.toast.options.retry;
  return (
    <div class="box flex-row flex-wrap items-center gap-2">
      <div class="box grow shrink min-w-0">
        <p class="text textRowTitle text-text">{props.toast.message}</p>
        <Show when={props.toast.options.reason}>
          {(reason) => (
            <p class="text textCaption" data-testid="toast-reason">
              {reason()}
            </p>
          )}
        </Show>
      </div>
      <Show when={retry()}>
        {(action) => (
          <Button
            title={action().label ?? t`Try again`}
            intent="neutral"
            variant="outline"
            size="sm"
            cue="retry"
            onClick={() => {
              props.onDismiss();
              action().onClick();
            }}
            dataSet={{ testid: 'toast-retry' }}
          />
        )}
      </Show>
    </div>
  );
}

function ToastCard(props: {
  readonly toast: Toast;
  readonly onDismiss: () => void;
}): JSX.Element {
  const retry = (): ToastRetry | undefined => props.toast.options.retry;
  const timers = useTimers();
  const [hovering, setHovering] = createSignal(false);
  const [focused, setFocused] = createSignal(false);
  createSteadyEffect(
    () => !retry() && !hovering() && !focused(),
    (timed) => {
      if (!timed) return undefined;
      const timer = timers.setTimeout(props.onDismiss, TOAST_DURATION_MS);
      return () => timers.clearTimeout(timer);
    }
  );
  return (
    <div
      onPointerEnter={(event) => setHovering(event.pointerType !== 'touch')}
      onPointerLeave={() => setHovering(false)}
      onFocusIn={() => setFocused(true)}
      onFocusOut={() => setFocused(false)}
    >
      <Notice
        tone={props.toast.tone}
        cue={props.toast.options.cue}
        onDismiss={props.onDismiss}
        dataSet={{ testid: 'toast', ...props.toast.options.dataSet }}
      >
        <ToastBody toast={props.toast} onDismiss={props.onDismiss} />
      </Notice>
    </div>
  );
}

type ToastSlot = {
  readonly current: Accessor<Toast | null>;
  readonly show: (
    tone: ToastTone,
    message: JSX.Element,
    options: ToastOptions
  ) => ToastDismiss;
  readonly dismiss: (id: number) => void;
};

function useToastSlot(): ToastSlot {
  const [current, setCurrent] = createSignal<Toast | null>(null);
  let latest = 0;
  const dismiss = (id: number): void => {
    if (id === latest) setCurrent(null);
  };
  const show: ToastSlot['show'] = (tone, message, options) => {
    latest += 1;
    const id = latest;
    setCurrent({ id, tone, message, options });
    return () => dismiss(id);
  };
  return { current, show, dismiss };
}

function ToastSlotView(props: { readonly slot: ToastSlot }): JSX.Element {
  return (
    <ToastStack>
      <Show when={props.slot.current()} keyed>
        {(toast) => (
          <ToastCard
            toast={toast}
            onDismiss={() => props.slot.dismiss(toast.id)}
          />
        )}
      </Show>
    </ToastStack>
  );
}

/**
 * Hosts {@link useToast} for the whole app, in the shared `ToastStack` host.
 * A word that leaves by itself ("Saved", "Link copied") shows one at a time,
 * the newest replacing the last. A failure with a way forward ("Try again")
 * has a place of its own, so no later success wipes it out before it is read;
 * it stays until it is used, dismissed or replaced by the next failure.
 * Mount once, above every screen.
 */
export function ToastProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const notes = useToastSlot();
  const failures = useToastSlot();
  const say =
    (tone: ToastTone): Say =>
    (message, options = {}) =>
      (options.retry === undefined ? notes : failures).show(
        tone,
        message,
        options
      );
  const toaster: Toaster = {
    success: say('success'),
    error: say('error'),
    info: say('info'),
  };
  return (
    <ToasterContext value={toaster}>
      {props.children}
      <ToastSlotView slot={failures} />
      <ToastSlotView slot={notes} />
    </ToasterContext>
  );
}
