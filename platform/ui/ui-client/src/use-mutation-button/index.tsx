import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js';
import type { ButtonProps } from '../button/index';
import type { ButtonPhase } from '../button-face';
import { raise } from '../button-parts/index';
import type {
  MutationOperation,
  MutationPhase,
  MutationStateTransition,
  UseMutationLifecycleResult,
} from '../mutation-lifecycle';
import { useMutationLifecycle } from '../mutation-lifecycle';
import {
  explanationOf,
  failureMark,
  MutationOutcomeUnknownError,
} from '../mutation-outcome-unknown-error';
import type { UiCue } from '../theme-context/index';
import { type ToastDismiss, type Toaster, useToast } from '../toaster/index';
import { LOADING_FACE_DELAY_MS, useSlowLoading } from '../use-slow-loading';

export { LOADING_FACE_DELAY_MS };

export type MutationButtonLabels = {
  idle: JSX.Element;
  loading?: JSX.Element | undefined;
  success?: string | undefined;
  error?: string | undefined;
};

export type UseMutationButtonParams = {
  operation: MutationOperation;
  labels: MutationButtonLabels;
  inlineError?: boolean | undefined;
  onSuccess?: (() => void) | undefined;
  onError?: ((error: Error) => void) | undefined;
  onPhaseChange?: ((transition: MutationStateTransition) => void) | undefined;
  disabled?: boolean | undefined;
  successCue?: UiCue | undefined;
  errorCue?: UiCue | undefined;
};

export type MutationButtonProps = Pick<
  ButtonProps,
  'title' | 'loading' | 'loadingLabel' | 'onClick' | 'disabled' | 'cue'
>;

export type MutationFabProps = {
  cue: 'none';
  loading: boolean;
  onClick: () => void;
  disabled: boolean;
  'aria-label': string;
  label: JSX.Element;
  loadingLabel: JSX.Element | undefined;
};

export type UseMutationButtonResult = {
  phase: Accessor<MutationPhase>;
  face: Accessor<ButtonPhase>;
  error: Accessor<Error | null>;
  run: () => Promise<void>;
  reset: () => void;
  buttonProps: MutationButtonProps;
  fabProps: MutationFabProps;
};

function nodeToAriaLabel(value: JSX.Element): string {
  if (typeof value === 'string') return value;
  if (value instanceof Element) return value.textContent;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

function ariaLabelForPhase(
  phase: ButtonPhase,
  labels: MutationButtonLabels
): string {
  return nodeToAriaLabel(
    phase === 'loading' ? (labels.loading ?? labels.idle) : labels.idle
  );
}

type OutcomeArgs = {
  lifecycle: UseMutationLifecycleResult;
  labels: () => MutationButtonLabels;
  inlineError?: boolean | undefined;
  onSuccess: () => void;
  disabled: () => boolean;
};

function reportSuccess(
  args: OutcomeArgs,
  toast: Toaster
): ToastDismiss | undefined {
  const success = args.labels().success;
  const dismiss =
    success === undefined ? undefined : toast.success(success, { cue: 'none' });
  try {
    args.onSuccess();
  } finally {
    args.lifecycle.reset();
  }
  return dismiss;
}

type FailureTexts = {
  readonly unconfirmed: string;
  readonly generic: string;
  readonly checkAgain: string;
  readonly tryAgain: string;
};

function reportFailure(
  args: OutcomeArgs,
  toast: Toaster,
  texts: FailureTexts
): ToastDismiss {
  const { lifecycle } = args;
  const error = lifecycle.error();
  const unknown = error instanceof MutationOutcomeUnknownError;
  const what = unknown
    ? texts.unconfirmed
    : (args.labels().error ?? texts.generic);
  const dismiss = toast.error(what, {
    cue: 'none',
    reason: explanationOf(error),
    dataSet: failureMark(error),
    retry: {
      label: unknown ? texts.checkAgain : texts.tryAgain,
      onClick: () => {
        if (!args.disabled()) void lifecycle.run();
      },
    },
  });
  lifecycle.reset();
  return dismiss;
}

function useOutcomeToasts(args: OutcomeArgs): void {
  const { t } = useLingui();
  const toast = useToast();
  const texts = (): FailureTexts => ({
    unconfirmed: t`Not confirmed yet`,
    generic: t`Something went wrong`,
    checkAgain: t`Check again`,
    tryAgain: t`Try again`,
  });
  let success: ToastDismiss | undefined;
  let failure: ToastDismiss | undefined;
  const clearFailure = (): void => {
    failure?.();
    failure = undefined;
  };
  onCleanup(clearFailure);
  createSteadyEffect(
    () => args.lifecycle.phase(),
    (phase) => {
      untrack(() => {
        if (phase === 'loading') {
          clearFailure();
          success?.();
          success = undefined;
        }
        if (phase === 'success') {
          clearFailure();
          success = reportSuccess(args, toast);
        }
        if (
          phase === 'error' &&
          (!args.inlineError ||
            args.lifecycle.error() instanceof MutationOutcomeUnknownError)
        )
          failure = reportFailure(args, toast, texts());
      });
    }
  );
}

type MutationBindings = {
  params: UseMutationButtonParams;
  face: Accessor<ButtonPhase>;
  click: () => void;
  disabled: () => boolean;
};

function mutationButtonProps(bindings: MutationBindings): MutationButtonProps {
  const { params, face, click, disabled } = bindings;
  return {
    cue: 'none',
    get title() {
      return params.labels.idle;
    },
    get loading() {
      return face() === 'loading';
    },
    get loadingLabel() {
      return params.labels.loading;
    },
    onClick: click,
    get disabled() {
      return disabled();
    },
  };
}

function mutationFabProps(bindings: MutationBindings): MutationFabProps {
  const { params, face, click, disabled } = bindings;
  return {
    cue: 'none',
    get loading() {
      return face() === 'loading';
    },
    get label() {
      return params.labels.idle;
    },
    get loadingLabel() {
      return params.labels.loading;
    },
    onClick: click,
    get disabled() {
      return disabled();
    },
    get 'aria-label'() {
      return ariaLabelForPhase(face(), params.labels);
    },
  };
}

export function useMutationButton(
  params: UseMutationButtonParams
): UseMutationButtonResult {
  const lifecycle = useMutationLifecycle({
    operation: (allowDeparture, whilePersonDecides) =>
      params.operation(allowDeparture, whilePersonDecides),
    onError: (error) => params.onError?.(error),
    onPhaseChange: (transition) => params.onPhaseChange?.(transition),
    get successCue() {
      return params.successCue;
    },
    get errorCue() {
      return params.errorCue;
    },
  });
  const slow = useSlowLoading(lifecycle.phase);
  const face = (): ButtonPhase => (slow() ? 'loading' : 'idle');
  useOutcomeToasts({
    lifecycle,
    labels: () => params.labels,
    inlineError: params.inlineError,
    onSuccess: () => params.onSuccess?.(),
    disabled: () => params.disabled ?? false,
  });
  const click = (): void => {
    void lifecycle.run();
  };
  const bindings: MutationBindings = {
    params,
    face,
    click,
    disabled: () => params.disabled ?? false,
  };
  return {
    phase: lifecycle.phase,
    face,
    error: lifecycle.error,
    run: lifecycle.run,
    reset: lifecycle.reset,
    buttonProps: mutationButtonProps(bindings),
    fabProps: mutationFabProps(bindings),
  };
}

export type ReadAgain = () => Promise<unknown>;

const SHOWN_WITHIN_MS = 500;

export type ReadingAgain = {
  readonly isSlow: Accessor<boolean>;
  readonly readAgain: () => void;
};

export function useReadAdvice(isOffline: () => boolean): Accessor<string> {
  const { t } = useLingui();
  return () =>
    isOffline()
      ? t`You're offline. Connect to the internet, then try again.`
      : t`Check your connection and try again.`;
}

export function useReadAgain(
  read: () => ReadAgain,
  advice: Accessor<string>
): ReadingAgain {
  const { t } = useLingui();
  const toast = useToast();
  const timers = useTimers();
  const [phase, setPhase] = createSignal<MutationPhase>('idle');
  let isGone = false;
  let settling: unknown;
  let takeBack: ToastDismiss | undefined;

  const failedAgain = (): void => {
    setPhase('idle');
    takeBack = toast.error(t`Still couldn't load`, { reason: advice() });
  };
  const attempt = async (): Promise<void> => {
    try {
      await read()();
    } finally {
      if (!isGone) settling = timers.setTimeout(failedAgain, SHOWN_WITHIN_MS);
    }
  };
  onCleanup(() => {
    isGone = true;
    timers.clearTimeout(settling);
    takeBack?.();
  });
  return {
    isSlow: useSlowLoading(phase),
    readAgain: () => {
      if (phase() === 'loading') return;
      takeBack?.();
      setPhase('loading');
      void attempt().catch(raise);
    },
  };
}
