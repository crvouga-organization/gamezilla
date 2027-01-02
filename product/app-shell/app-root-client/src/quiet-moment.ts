import { isActivityHeld } from '@product/app-env-client/activity-hold';
import { isAppBroken } from './app-broken';
import type { QuietMoment } from './live-update';
import {
  type watchQuietMoment,
  wouldAskBeforeLeaving,
} from './web-quiet-moment';

const RESTING_PLACES: ReadonlySet<string> = new Set([
  '/',
  '/search',
  '/notifications',
  '/profile',
  '/more',
  '/more/about',
  '/more/performance',
  '/more/server-status',
  '/more/sound',
  '/more/sync',
  '/more/troubleshooting',
]);

export function appQuietMoment(
  page: ReturnType<typeof watchQuietMoment>,
  window: EventTarget & { readonly location: { readonly pathname: string } }
): QuietMoment {
  return {
    idleMs: page.idleMs,
    isBusy: () =>
      !RESTING_PLACES.has(window.location.pathname) ||
      isActivityHeld() ||
      page.isInUse(),
    wouldLose: () => page.hasDraft() || wouldAskBeforeLeaving(window),
    isBroken: isAppBroken,
  };
}
