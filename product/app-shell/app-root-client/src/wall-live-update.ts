// @io-wall-ok timers

import { tabStorageArea } from '@platform/browser-client/web-storage-area';
import { reloadApp } from '@product/app-root-shared/reload-app';
import { technicalKey } from '@product/product-identity-shared/technical-names';
import { keepAppCurrent, type LiveUpdatePorts } from './live-update';
import { appQuietMoment } from './quiet-moment';
import { createReleaseJudge, parseRunningBuild } from './release-signal';
import { createRestartLimit } from './restart-limit';
import { downloadGameUpdate, prepareGameUpdate } from './wall-offline-play';
import { readRelease } from './wall-read-release';
import { watchQuietMoment } from './web-quiet-moment';

const DOWNLOAD_TIMEOUT_MS = 3 * 60_000;
const ACTIVATE_TIMEOUT_MS = 10_000;
const DOWNLOADS_BEFORE_PLAIN_RESTART = 3;

export function keepWebAppCurrent(
  lifecycle: LiveUpdatePorts['lifecycle'],
  time: Pick<LiveUpdatePorts, 'timers' | 'now'> & {
    readonly date: () => number;
  }
): () => void {
  const running = parseRunningBuild(
    document.querySelector('meta[name="client-build"]')?.getAttribute('content')
  );
  if (running === undefined) return () => undefined;
  const page = watchQuietMoment(document, time.now);
  const wants = createReleaseJudge(running);
  const limit = createRestartLimit(
    tabStorageArea,
    technicalKey('live-update', ':'),
    time.date
  );
  const failed = new Map<string, number>();
  const app = keepAppCurrent({
    timers: time.timers,
    now: time.now,
    lifecycle,
    moment: appQuietMoment(page, window),
    worksInBackground: true,
    find: async (staged) => {
      const release = await readRelease(location.origin);
      if (release === undefined) return staged;
      if (!wants(release)) return undefined;
      if (staged?.id === release.client) return staged;
      if (!limit.allows(release.client)) return undefined;
      const failures = failed.get(release.client) ?? 0;
      const downloaded =
        failures >= DOWNLOADS_BEFORE_PLAIN_RESTART ||
        (await downloadGameUpdate(
          AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
        ).catch(() => false));
      if (!downloaded) {
        failed.set(release.client, failures + 1);
        return staged;
      }
      return {
        id: release.client,
        apply: async () => {
          limit.record(release.client);
          await prepareGameUpdate(AbortSignal.timeout(ACTIVATE_TIMEOUT_MS));
          reloadApp();
        },
      };
    },
  });
  return () => {
    app.stop();
    page.stop();
  };
}
