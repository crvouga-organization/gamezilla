import { prefetchDeferred } from '@platform/async-shared/deferred';

export async function loadStoryCode(): Promise<void> {
  await prefetchDeferred();
}
