import { waitUntil } from '@platform/sync-engine-harness/wait-until';
import type { ContentHarness } from './content-system';

const HARNESS_RPC_TIMEOUT_MS = 5_000;
const CLIENT_QUERY_RETRY_MS = 1_000;
const CONTENT_SYNC_BUDGET_MS =
  2 * (HARNESS_RPC_TIMEOUT_MS + CLIENT_QUERY_RETRY_MS);

export function contentWait(
  s: ContentHarness
): (ready: () => boolean) => Promise<void> {
  return (ready) => waitForContent(s, () => Promise.resolve(ready()));
}

export async function waitForContent(
  s: ContentHarness,
  predicate: () => Promise<boolean>
): Promise<void> {
  await waitUntil(
    {
      seed: s.seed,
      scheduler: s.session.scheduler.underlying,
      network: s.session.network,
    },
    predicate,
    { withinMs: CONTENT_SYNC_BUDGET_MS }
  );
}
