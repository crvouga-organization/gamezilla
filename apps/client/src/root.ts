// @io-wall-ok build

import './polyfill-entry';
import { globalHttpFetch } from '@platform/http-client-shared/global';
import { keptPlace } from '@product/app-root-client/kept-place';
import { keptScroll } from '@product/app-root-client/kept-scroll';
import { hasAnyPriorLocalDatabase } from '@product/app-root-client/local-db-boot-marker';
import {
  showBrowserStartupFailure,
  startBrowserApplication,
  startupFailureReference,
} from '@product/app-root-client/start-browser-application';
import { tabMark } from '@product/app-root-client/tab-mark';
import { installOffer } from '@product/app-root-client/wall-install-offer';
import { wallOfflineNetworkController } from '@product/app-root-client/wall-offline-network';
import {
  createWallOfflineHttp,
  evaluateOpeningStagesOnWall,
  preloadStagedModulesOnWall,
  refreshStartupModulesOnWall,
  wallCreateId,
  warmLocalDatabase,
  watchStartupStallOnWall,
} from '@product/app-root-client/wall-startup';
import { bugReportEndpoint } from '@product/feedback-client/sender';
import { bootBrowserBugReports } from '@product/feedback-client/wall';
import { technicalKey } from '@product/product-identity-shared/technical-names';
import { revealNativeSplash } from './load-platform-ports';

if (import.meta.env.PROD && import.meta.env.MODE !== 'mobile')
  installOffer.listen(window);

const installed = import.meta.env.MODE === 'mobile';
const kept = installed ? keptPlace.take(location) : undefined;
if (installed) keptScroll.restore();
if (kept !== undefined) history.replaceState(null, '', kept);
const restore = !installed && hasAnyPriorLocalDatabase();
if (location.protocol !== 'capacitor:' && (installed || restore)) {
  warmLocalDatabase();
}

const STARTUP_RECOVERY = tabMark(technicalKey('dev-startup-recovery', ':'));
const STALL_RELOAD = tabMark(technicalKey('startup-stall-reload', ':'));
const offline = wallOfflineNetworkController();
const startupHttp = createWallOfflineHttp(offline, { fetch: globalHttpFetch });

function reloadWithCurrentModules(): void {
  void refreshStartupModulesOnWall(document).then(() => location.reload());
}

function startApplication(): Promise<void> {
  return startBrowserApplication({
    load: async () => {
      if (restore) preloadStagedModulesOnWall('returning');
      await evaluateOpeningStagesOnWall(document);
      await import('./main');
    },
    refreshAssets: () => refreshStartupModulesOnWall(document),
    recoveryAttempted: STARTUP_RECOVERY.isSet,
    markRecoveryAttempted: STARTUP_RECOVERY.set,
    clearRecoveryAttempted: STARTUP_RECOVERY.clear,
    reload: () => location.reload(),
    showFailure: (error) => {
      revealNativeSplash();
      showBrowserStartupFailure({
        document,
        reload: reloadWithCurrentModules,
        development: import.meta.env.DEV,
        reference: startupFailureReference(
          import.meta.env.VITE_COMMIT_HASH ?? '',
          wallCreateId
        ),
        ...(import.meta.env.DEV ? { error } : {}),
      });
    },
  });
}

watchStartupStallOnWall({
  document,
  reload: reloadWithCurrentModules,
  autoReloadAttempted: STALL_RELOAD.isSet,
  markAutoReloadAttempted: STALL_RELOAD.set,
  clearAutoReloadAttempted: STALL_RELOAD.clear,
});

bootBrowserBugReports({
  build: import.meta.env.VITE_COMMIT_HASH ?? 'unknown',
  endpoint: import.meta.env.DEV
    ? '/api/bug-reports'
    : bugReportEndpoint(import.meta.env.VITE_API_URL || location.origin),
  applicationErrorEvent: 'product-crash',
  automaticCrashes: import.meta.env.PROD,
  http: startupHttp,
  startApplication,
});
