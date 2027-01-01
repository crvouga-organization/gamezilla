import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { AuthSessionState } from '@platform/sign-in-shared/auth-session-state';
import { defineContext } from '@platform/solid-context-client/define-context';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  type ParentProps,
  untrack,
} from 'solid-js';
import type { SessionSave } from './save-session';

type SessionSaveSignal = {
  readonly state: Accessor<SessionSave>;
  readonly report: (state: SessionSave) => void;
};

const AuthClientPortContext = defineContext<{
  readonly port: AuthClientPort;
  readonly save: SessionSaveSignal;
}>('AuthClientPort');

export function AuthClientProvider(
  props: ParentProps<{ readonly port: AuthClientPort }>
): JSX.Element {
  const [state, report] = createSignal<SessionSave>(null);
  const value = {
    port: untrack(() => props.port),
    save: { state, report },
  };
  return (
    <AuthClientPortContext.Provider value={value}>
      {props.children}
    </AuthClientPortContext.Provider>
  );
}

export function useAuthClientPort(): AuthClientPort {
  return AuthClientPortContext.use().port;
}

export function useSessionSave(): SessionSaveSignal {
  return AuthClientPortContext.use().save;
}

export function useAuth(): AuthSessionState {
  const snapshot = createSubscriptionSignal(useAuthClientPort().session);
  return {
    get isHydrated() {
      return snapshot().isHydrated;
    },
    get session() {
      return snapshot().session;
    },
    get error() {
      return snapshot().error;
    },
  };
}
