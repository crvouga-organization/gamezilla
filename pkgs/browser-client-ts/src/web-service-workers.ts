// @io-wall-ok coordination
import { maybeMissing } from './maybe-missing';

export function webServiceWorkers(): ServiceWorkerContainer | null {
  if (typeof navigator === 'undefined') return null;
  return maybeMissing(navigator.serviceWorker) ?? null;
}
