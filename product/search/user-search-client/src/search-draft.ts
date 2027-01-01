import { createSteadySignal } from '@platform/clock-client/steady';
import type { Accessor } from 'solid-js';

export function createSearchDraft(
  userId: Accessor<string>,
  canSearch: Accessor<boolean>
) {
  // Signing in can upgrade a guest in place, keeping their local user ID.
  return createSteadySignal(
    () => ({ userId: userId(), canSearch: canSearch() }),
    () => ''
  );
}
