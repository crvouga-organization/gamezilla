import { apiRequestAsyncLocalStorage } from '@libs/app-root-shared-ts/request-scope';

export function settleAfterResponse(
  followOn: () => Promise<void>
): Promise<void> {
  const afterResponse = apiRequestAsyncLocalStorage.getStore()?.afterResponse;
  if (afterResponse === undefined) return followOn();
  afterResponse(followOn);
  return Promise.resolve();
}
