import { createSteadySignal } from '@platform/clock-client/steady';
import type { Accessor } from 'solid-js';

export function createSearchDraft(
  userId: Accessor<string>,
  canSearch: Accessor<boolean>
) {
  return createSteadySignal(
    () => ({ userId: userId(), canSearch: canSearch() }),
    () => ''
  );
}
