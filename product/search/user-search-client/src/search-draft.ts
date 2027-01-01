import { createSteadySignal } from '@platform/clock-client/steady';
import { useIsSignedIn } from '@product/auth-client/access-facts';
import { useMyId } from '@product/auth-client/use-current-user';
import type { Accessor } from 'solid-js';

export function createSearchDraft(
  userId: Accessor<string>,
  signedIn: Accessor<boolean>
) {
  // Signing in can upgrade a guest in place, keeping their local user ID.
  return createSteadySignal(
    () => ({ userId: userId(), signedIn: signedIn() }),
    () => ''
  );
}

export function useSearchDraft() {
  return createSearchDraft(useMyId(), useIsSignedIn());
}
