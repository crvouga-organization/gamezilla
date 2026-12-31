import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { Timers } from '@platform/clock-shared/types';
import type {
  OpenAuthSession,
  OpenAuthSessionResult,
} from '@platform/sign-in-shared/open-auth-session';

export type { OpenAuthSession } from '@platform/sign-in-shared/open-auth-session';

export const LEAVES_WITHIN_MS = 30_000;

export function createWallOpenAuthSession(
  timers: Timers,
  page: Pick<PageLifecycle, 'onReturn'> = webPageLifecycle()
): OpenAuthSession {
  return (authorizationUrl) => {
    const { promise, resolve } = Promise.withResolvers<OpenAuthSessionResult>();
    const stay = (): void => {
      stop();
      timers.clearTimeout(stillHere);
      resolve({ type: 'cancel' });
    };
    const stop = page.onReturn((isRestored) => {
      if (isRestored) stay();
    });
    const stillHere = timers.setTimeout(stay, LEAVES_WITHIN_MS);
    window.location.assign(authorizationUrl);
    return promise;
  };
}
