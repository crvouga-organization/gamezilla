import { keptPlace } from './kept-place';
import { keptScroll } from './kept-scroll';
import { keepAppCurrent, type LiveUpdatePorts } from './live-update';
import {
  createBackgroundHold,
  createMobileUpdateFinder,
  type NativeUpdater,
} from './mobile-live-updates';
import { appQuietMoment } from './quiet-moment';
import { readRelease } from './wall-read-release';
import { watchQuietMoment } from './web-quiet-moment';

export function keepMobileAppCurrent(
  lifecycle: LiveUpdatePorts['lifecycle'],
  time: Pick<LiveUpdatePorts, 'timers' | 'now'>,
  build: { readonly origin: string; readonly commit: string },
  updater: NativeUpdater & {
    readonly onReady: (ready: () => void) => () => void;
  }
): () => void {
  const page = watchQuietMoment(document, time.now);
  const app = keepAppCurrent({
    timers: time.timers,
    now: time.now,
    lifecycle,
    moment: appQuietMoment(page, window),
    worksInBackground: false,
    restartsUnseen: false,
    onPlaying: createBackgroundHold(updater),
    onWaiting: () => {
      keptPlace.keep(location);
      keptScroll.keep();
    },
    find: createMobileUpdateFinder({
      updater,
      commit: build.commit,
      now: time.now,
      release: () => readRelease(build.origin),
    }),
  });
  const stopListening = updater.onReady(app.check);
  return () => {
    stopListening();
    app.stop();
    page.stop();
  };
}
