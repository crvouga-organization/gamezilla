import { maybeMissing } from '@platform/browser-client/maybe-missing';
import { webServiceWorkers } from '@platform/browser-client/web-service-workers';
import type { Timers } from '@platform/clock-shared/types';
import type { PushPort } from '@platform/device-shared/push';
import { createWebPush } from '@platform/device-shared/web-push';
import { isOpenInSafariTab } from './wall-web-device';

export async function wallWebPush(
  timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>
): Promise<PushPort | null> {
  const workers = webServiceWorkers();
  if (workers === null) return null;
  const notifications =
    maybeMissing(globalThis.PushManager) === undefined
      ? null
      : (maybeMissing(globalThis.Notification) ?? null);
  if (notifications === null && !isOpenInSafariTab()) return null;
  await workers.ready;
  return createWebPush({ workers, notifications, timers });
}
