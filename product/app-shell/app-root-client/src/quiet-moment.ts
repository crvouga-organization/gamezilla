import type { QuietMoment } from './live-update';
import {
  type watchQuietMoment,
  wouldAskBeforeLeaving,
} from './web-quiet-moment';

export function appQuietMoment(
  page: ReturnType<typeof watchQuietMoment>,
  window: EventTarget & { readonly location: { readonly pathname: string } }
): QuietMoment {
  return {
    idleMs: page.idleMs,
    isBusy: () =>
      window.location.pathname.startsWith('/space/') ||
      page.isEditing() ||
      page.hasOpenLayer(),
    wouldLose: () => page.hasDraft() || wouldAskBeforeLeaving(window),
  };
}
