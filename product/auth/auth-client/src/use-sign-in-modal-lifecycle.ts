import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSecureStorageStore } from '@platform/secure-storage-client/solid';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import type { AuthSessionState } from '@platform/sign-in-shared/auth-session-state';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import {
  useOptionalRouter,
  usePathname,
} from '@platform/ui-semantic-client/semantic-navigation';
import {
  resolveSignInReturnHref,
  SignInPendingStore,
} from '@product/auth-shared/sign-in-pending-parse';
import { type Accessor, createSignal, untrack } from 'solid-js';
import { useAuthClientPort, useSessionSave } from './auth-client-provider';
import { useFreshAuthToken } from './use-fresh-auth-token';

export type SignInPhase = 'idle' | 'loading' | 'success' | 'error';

export type UseSignInModalLifecycleParams = {
  resumePending: Accessor<boolean>;
  onError?: ((error: Error) => void) | undefined;
};

export type UseSignInModalLifecycleResult = {
  phase: Accessor<SignInPhase>;
  error: Accessor<Error | null>;
  start: (runner: () => Promise<void>) => Promise<void>;
  reset: () => void;
  dismiss: () => void;
};

const RESUME_PENDING_TIMEOUT_MS = 12_000;

function useResumePendingEffect(args: {
  resumePending: Accessor<boolean>;
  awaitingCallback: Accessor<boolean>;
  startInFlightRef: { current: boolean };
  store: SecureStorageStore;
  setPhase: (phase: SignInPhase) => void;
  setAwaitingCallback: (value: boolean) => void;
  setError: (error: Error | null) => void;
}): void {
  const timers = useTimers();
  createSteadyEffect(
    () => args.resumePending(),
    (resumePending) => {
      if (!resumePending || args.startInFlightRef.current) return;
      args.setPhase('loading');
      args.setAwaitingCallback(true);
      const timer = timers.setTimeout(() => {
        if (args.startInFlightRef.current) return;
        if (!args.awaitingCallback()) return;
        void new SignInPendingStore(args.store).clear().catch(() => undefined);
        args.setAwaitingCallback(false);
        args.setError(new AuthFlowError('expired'));
        args.setPhase('error');
      }, RESUME_PENDING_TIMEOUT_MS);
      return () => timers.clearTimeout(timer);
    }
  );
}

function useSignInOutcomeEffect(args: {
  phase: Accessor<SignInPhase>;
  awaitingCallback: Accessor<boolean>;
  resumePending: Accessor<boolean>;
  startInFlightRef: { current: boolean };
  authState: Accessor<AuthSessionState>;
  localToken: Accessor<string | null>;
  store: SecureStorageStore;
  onError: ((error: Error) => void) | undefined;
  setAwaitingCallback: (value: boolean) => void;
  setError: (error: Error | null) => void;
  setPhase: (phase: SignInPhase) => void;
}): void {
  const save = useSessionSave();
  createSteadyEffect(
    () => ({
      authState: args.authState(),
      saved: save.state() === null && args.localToken() !== null,
      resuming: args.resumePending() && args.phase() !== 'success',
      waiting: args.phase() === 'loading' && args.awaitingCallback(),
      saveState: save.state(),
    }),
    ({ authState, saved, resuming, waiting, saveState }) => {
      if (args.startInFlightRef.current || saveState === 'saving') return;
      if (saved && (resuming || waiting)) {
        args.setAwaitingCallback(false);
        args.setPhase('success');
        return;
      }
      if (!waiting || !authState.isHydrated) return;
      const error = saveState ?? authState.error;
      if (error === null) return;
      args.setAwaitingCallback(false);
      void new SignInPendingStore(args.store).clear().catch(() => undefined);
      args.onError?.(error);
      args.setError(error);
      args.setPhase('error');
      save.report(null);
    }
  );
}

function createSignInStart(args: {
  store: SecureStorageStore;
  pathname: Accessor<string>;
  now: () => number;
  startInFlightRef: { current: boolean };
  onError: ((error: Error) => void) | undefined;
  setAwaitingCallback: (value: boolean) => void;
  setError: (error: Error | null) => void;
  setPhase: (phase: SignInPhase) => void;
}): (runner: () => Promise<void>) => Promise<void> {
  return async (runner: () => Promise<void>): Promise<void> => {
    args.setError(null);
    args.setPhase('loading');
    args.startInFlightRef.current = true;
    const returnHref = resolveSignInReturnHref(args.pathname());
    try {
      void new SignInPendingStore(args.store)
        .mark(args.now, {
          ...(returnHref !== undefined ? { returnHref } : {}),
        })
        .catch(() => undefined);
      await runner();
    } catch (e) {
      args.startInFlightRef.current = false;
      await new SignInPendingStore(args.store).clear().catch(() => undefined);
      const err = e instanceof Error ? e : new Error(String(e));
      args.onError?.(err);
      args.setError(err);
      args.setPhase('error');
      return;
    }
    args.startInFlightRef.current = false;
    args.setAwaitingCallback(true);
  };
}

function createLifecycleControls(args: {
  store: SecureStorageStore;
  startInFlightRef: { current: boolean };
  setPhase: (phase: SignInPhase) => void;
  setError: (error: Error | null) => void;
  setAwaitingCallback: (value: boolean) => void;
}): Pick<UseSignInModalLifecycleResult, 'reset' | 'dismiss'> {
  const reset = () => {
    args.startInFlightRef.current = false;
    args.setPhase('idle');
    args.setError(null);
    args.setAwaitingCallback(false);
  };

  const dismiss = () => {
    void new SignInPendingStore(args.store).clear().catch(() => undefined);
    reset();
  };

  return { reset, dismiss };
}

export function useSignInModalLifecycle({
  resumePending,
  onError,
}: UseSignInModalLifecycleParams): UseSignInModalLifecycleResult {
  const store = useSecureStorageStore();
  const port = useAuthClientPort();
  const router = useOptionalRouter();
  const pathname = usePathname();
  const clock = useClock();
  const authState = createSubscriptionSignal(port.session);
  const localToken = useFreshAuthToken();
  const startInFlightRef = { current: false };
  const resumedAtMount = untrack(resumePending);
  const [phase, setPhase] = createSignal<SignInPhase>(
    resumedAtMount ? 'loading' : 'idle'
  );
  const [error, setError] = createSignal<Error | null>(null);
  const [awaitingCallback, setAwaitingCallback] = createSignal(resumedAtMount);

  useResumePendingEffect({
    resumePending,
    awaitingCallback,
    startInFlightRef,
    store,
    setPhase,
    setAwaitingCallback,
    setError,
  });
  useSignInOutcomeEffect({
    phase,
    awaitingCallback,
    resumePending,
    startInFlightRef,
    authState,
    localToken,
    store,
    onError,
    setAwaitingCallback,
    setError,
    setPhase,
  });

  const start = createSignInStart({
    store,
    pathname: () => router?.currentHref?.() ?? pathname(),
    now: () => clock.now(),
    startInFlightRef,
    onError,
    setAwaitingCallback,
    setError,
    setPhase,
  });

  const controls = createLifecycleControls({
    store,
    startInFlightRef,
    setPhase,
    setError,
    setAwaitingCallback,
  });

  return { phase, error, start, ...controls };
}
