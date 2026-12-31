// @io-wall-ok random

import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import { createBrowserObjectStore } from '@platform/object-store-opfs-client/wall-browser-fs';
import { i18n } from '@product/app-root-shared/i18n';
import { bootProductHarnessSession } from './boot-product-harness';
import { openEmulatorGateway } from './emulator-gateway';
import { openNotificationsEmulator } from './notifications-emulator';
import type { ConsoleEnv } from './root-app';

export function wallConsoleEnv(): ConsoleEnv {
  const http = createGlobalHttpClient();
  const snapshotStore = createBrowserObjectStore({
    baseDir: 'product-harness-snapshots',
  });
  return {
    i18n,
    createId: () => crypto.randomUUID(),
    random: () => Math.random(),
    ports: {
      clock: wallClock,
      timers: wallTimers,
      fetch: http.fetch,
      async bootProductHarness(options) {
        return bootProductHarnessSession(
          {
            clock: wallClock,
            timers: wallTimers,
            snapshotStore,
            openEmulatorGateway,
            openNotifications: openNotificationsEmulator,
          },
          options
        );
      },
      notebookStore: createBrowserObjectStore({ baseDir: 'sql-notebooks' }),
    },
  };
}
