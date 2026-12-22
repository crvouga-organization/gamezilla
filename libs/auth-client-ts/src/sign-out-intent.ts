import { type Accessor, createContext, useContext } from 'solid-js';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
} from './auth-bridge-refresh';

export type SignOutIntent = {
  readonly expect: () => void;
  readonly cancel: () => void;
  readonly countUnshared: () => Promise<number>;
  readonly forgetUnshared: () => Promise<void>;
};

const NO_BRIDGE: SignOutIntent = {
  expect: () => undefined,
  cancel: () => undefined,
  countUnshared: async () => 0,
  forgetUnshared: async () => undefined,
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
      deps().signOutIntentRef.current = false;
    },
    countUnshared: () => new AuthBridgeRefresh(deps()).countUnshared(),
    forgetUnshared: () => new AuthBridgeRefresh(deps()).forgetUnshared(),
  };
}

export function useSignOutIntent(): SignOutIntent {
  return useContext(SignOutIntentContext);
}
