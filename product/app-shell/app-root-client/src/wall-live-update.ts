// @io-wall-ok timers

import { tabStorageArea } from '@platform/browser-client/web-storage-area';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import {
  canHoldScreen,
  restartBehindHeldScreen,
} from '@platform/ui-recovery-client/held-screen';
import { reloadApp } from '@product/app-root-shared/reload-app';
import { technicalKey } from '@product/product-identity-shared/technical-names';
import { isAppBroken } from './app-broken';
import { keptScroll } from './kept-scroll';
import {
  keepAppCurrent,
  type LiveUpdatePorts,
  type StagedUpdate,
} from './live-update';
import { createPlayingTabs } from './playing-tabs';
import { appQuietMoment } from './quiet-moment';
import { createReleaseJudge, parseRunningBuild } from './release-signal';
import { createRestartLimit } from './restart-limit';
import {
  downloadGameUpdate,
  isNextReleaseOpenable,
  prepareGameUpdate,
} from './wall-offline-play';
import { readPublishedBuild, readRelease } from './wall-read-release';
import { watchQuietMoment } from './web-quiet-moment';

const DOWNLOAD_TIMEOUT_MS = 3 * 60_000;
const ACTIVATE_TIMEOUT_MS = 3_000;
const DOWNLOADS_BEFORE_PLAIN_RESTART = 3;

type WallTime = Pick<LiveUpdatePorts, 'timers' | 'now'> & {
  readonly date: () => number;
  readonly createId: () => string;
};

type WebRestart = {
  readonly id: string;
  readonly running: string;
  readonly isDownloaded: boolean;
  readonly tabs: ReturnType<typeof createPlayingTabs>;
  readonly limit: ReturnType<typeof createRestartLimit>;
};

function holdAndRestart(): boolean {
  return restartBehindHeldScreen({
    window,
    document,
    location,
    onSwap: (run) => addEventListener('pageswap', run, { once: true }),
    storage: tabStorageArea,
  });
}

function webUpdate(restart: WebRestart): StagedUpdate {
  const { id, running, isDownloaded, tabs, limit } = restart;
  return {
    id,
    apply: async (mayRestart) => {
      if (await tabs.isAnotherPlaying()) return 'interrupted';
      const published = await readPublishedBuild(location.origin);
      if (published === undefined || published.client === running)
        throw new Error('The published page is not a new release');
      let canHold = false;
      if (isDownloaded) {
        const prepared = await prepareGameUpdate(
          AbortSignal.timeout(ACTIVATE_TIMEOUT_MS)
        );
        canHold = prepared !== null && limit.isFirst(id);
        if (prepared === false && !(await isNextReleaseOpenable()))
          throw new Error('The release did not start');
      }
      if (!mayRestart()) return 'interrupted';
      limit.record(id);
      keptScroll.keep();
      if (!canHold || !holdAndRestart()) reloadApp();
      return 'restarting';
    },
  };
}

function createWebUpdateFinder(
  running: NonNullable<ReturnType<typeof parseRunningBuild>>,
  tabs: WebRestart['tabs'],
  limit: WebRestart['limit']
): LiveUpdatePorts['find'] {
  const wants = createReleaseJudge(running);
  const failed = new Map<string, number>();
  return async (staged) => {
    const release = await readRelease(location.origin).catch(() => undefined);
    if (release === undefined) return staged;
    const id = release.client;
    if (!wants(release)) return undefined;
    if (staged?.id === id) return staged;
    if (!limit.allows(id)) return undefined;
    const failures = failed.get(id) ?? 0;
    const isDownloaded = await downloadGameUpdate(
      AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
    ).catch(() => false);
    if (
      !isDownloaded &&
      !isAppBroken() &&
      failures < DOWNLOADS_BEFORE_PLAIN_RESTART
    ) {
      failed.set(id, failures + 1);
      return staged;
    }
    return webUpdate({
      id,
      running: running.client,
      isDownloaded,
      tabs,
      limit,
    });
  };
}

export function keepWebAppCurrent(
  lifecycle: LiveUpdatePorts['lifecycle'],
  time: WallTime
): () => void {
  const running = parseRunningBuild(
    document.querySelector('meta[name="client-build"]')?.getAttribute('content')
  );
  if (running === undefined) return () => undefined;
  const page = watchQuietMoment(document, time.now);
  const tabs = createPlayingTabs(webTabLocks(), time.createId());
  const limit = createRestartLimit(
    tabStorageArea,
    technicalKey('live-update', ':'),
    time.date
  );
  const app = keepAppCurrent({
    timers: time.timers,
    now: time.now,
    lifecycle,
    moment: appQuietMoment(page, window),
    worksInBackground: true,
    restartsUnseen: canHoldScreen(window),
    onPlaying: tabs.report,
    find: createWebUpdateFinder(running, tabs, limit),
  });
  return () => {
    app.stop();
    page.stop();
  };
}
