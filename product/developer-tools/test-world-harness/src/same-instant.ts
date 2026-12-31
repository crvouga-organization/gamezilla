import { partsUnderWay } from '@platform/async-shared/deferred';
import type { ProductHarness } from './harness';

const TRAVEL_STEP_MS = 50;

export async function finishThisInstant(s: ProductHarness): Promise<void> {
  const travelling = partsUnderWay().onTheWay > 0;
  await s.session.advanceTime(travelling ? TRAVEL_STEP_MS : 0);
  await s.harness.drainServerFetch();
}
