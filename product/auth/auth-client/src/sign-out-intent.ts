import { type Accessor, createContext, useContext } from 'solid-js';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
} from './auth-bridge-refresh';

export type ConfirmSignOut = ((discard: boolean) => boolean) & {
  readonly current?: () => boolean;
  readonly read?: () => Promise<number>;
};

export type SignOutIntent = {
  readonly expect: () => void;
  readonly cancel: () => void;
  readonly prepareConfirmation?: () => ConfirmSignOut;
  readonly countUnshared: () => Promise<number>;
  readonly forgetUnshared: () => Promise<void>;
  readonly becomeGuest: () => Promise<void>;
  readonly introduceGuest: () => void;
};

const NO_BRIDGE: SignOutIntent = {
  expect: () => undefined,
  cancel: () => undefined,
  countUnshared: async () => 0,
  forgetUnshared: async () => undefined,
  becomeGuest: async () => undefined,
  introduceGuest: () => undefined,
};

export const SignOutIntentContext = createContext<SignOutIntent>(NO_BRIDGE);

export function signOutIntentOf(
  deps: Accessor<AuthBridgeRefreshDeps>
): SignOutIntent {
  return {
    expect: () => {
      const refs = deps();
      refs.signOutIntentRef.current = true;
      refs.lastSyncedTokenRef.current = null;
      refs.pendingTokenRef.current = null;
      refs.signingInTokenRef.current = null;
    },
    cancel: () => {
      const intent = deps().signOutIntentRef;
      intent.current = false;
      intent.confirmation = undefined;
    },
    prepareConfirmation: () =>
      new AuthBridgeRefresh(deps()).prepareConfirmation(),
    countUnshared: () => new AuthBridgeRefresh(deps()).countUnshared(),
    forgetUnshared: () => new AuthBridgeRefresh(deps()).forgetUnshared(),
    becomeGuest: () => new AuthBridgeRefresh(deps()).becomeGuest(),
    introduceGuest: () => {
      void new AuthBridgeRefresh(deps()).introduceGuest();
    },
  };
}

export function useSignOutIntent(): SignOutIntent {
  return useContext(SignOutIntentContext);
}
