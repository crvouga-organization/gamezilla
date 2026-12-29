// @io-wall-ok network build

import { preloadOpening } from '@platform/ui-recovery-client/opening';
import { hasAnyPriorLocalDatabase } from '@product/app-root-client/local-db-boot-marker';
import {
  showBrowserStartupFailure,
  startBrowserApplication,
  startupFailureReference,
} from '@product/app-root-client/start-browser-application';
import { tabMark } from '@product/app-root-client/tab-mark';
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
import { openingReady } from './opening-ready';

export type FreshLandingClick = {
  readonly t: string | null;
  readonly r: string | null;
  readonly l: string;
};

const STARTUP_RECOVERY = tabMark(technicalKey('dev-startup-recovery', ':'));
const STALL_RELOAD = tabMark(technicalKey('startup-stall-reload', ':'));

function reloadWithCurrentModules(): void {
  void refreshStartupModulesOnWall(document).then(() => location.reload());
}

function findReplayTarget(
  root: HTMLElement,
  click: FreshLandingClick
): HTMLElement | null {
  if (click.t !== null && click.t !== '') {
    const byId = root.querySelector<HTMLElement>(
      `[data-testid="${CSS.escape(click.t)}"]`
    );
    if (byId !== null) return byId;
  }
  if (click.r === 'tab' && click.l !== '') {
    for (const tab of root.querySelectorAll<HTMLElement>('[role="tab"]')) {
      if ((tab.textContent ?? '').trim() === click.l) return tab;
    }
  }
  return null;
}

function replayClickAfterReveal(
  getPendingClick: () => FreshLandingClick | null
): void {
  const shell = document.querySelector('[data-fresh-landing-shell]');
  if (shell === null) return;
  const observer = new MutationObserver(() => {
    if (document.querySelector('[data-fresh-landing-shell]') !== null) return;
    observer.disconnect();
    const pending = getPendingClick();
    if (pending === null) return;
    const root = document.getElementById('root');
    if (root === null) return;
    const target = findReplayTarget(root, pending);
    target?.click();
  });
  observer.observe(document.body, { childList: true });
}

function prepareLocalDatabase(printed: boolean): void {
  if (hasAnyPriorLocalDatabase() || printed) warmLocalDatabase();
  else {
    document.addEventListener('app:warm-local-database', warmLocalDatabase, {
      once: true,
    });
  }
}

export function bootProductApp(
  getPendingClick: () => FreshLandingClick | null = () => null
): void {
  const printed = document.querySelector('[data-fresh-landing-shell]') !== null;
  prepareLocalDatabase(printed);
  replayClickAfterReveal(getPendingClick);

  const offline = wallOfflineNetworkController();
  const startupHttp = createWallOfflineHttp(offline, {
    fetch: (input, init) => globalThis.fetch(input, init),
  });

  function startApplication(): Promise<void> {
    return startBrowserApplication({
      load: async () => {
        const opening = evaluateOpeningStagesOnWall(document);
        if (printed) preloadStagedModulesOnWall('landing');
        await openingReady({
          scripts: opening,
          styles: preloadOpening(document, 'opening-styles').flat(),
          recoveryAttempted: STARTUP_RECOVERY.isSet,
        });
        await import('./main');
      },
      refreshAssets: () => refreshStartupModulesOnWall(document),
      recoveryAttempted: STARTUP_RECOVERY.isSet,
      markRecoveryAttempted: STARTUP_RECOVERY.set,
      clearRecoveryAttempted: STARTUP_RECOVERY.clear,
      reload: () => location.reload(),
      showFailure: (error) =>
        showBrowserStartupFailure({
          document,
          reload: reloadWithCurrentModules,
          development: import.meta.env.DEV,
          reference: startupFailureReference(
            import.meta.env.VITE_COMMIT_HASH ?? '',
            wallCreateId
          ),
          ...(import.meta.env.DEV ? { error } : {}),
        }),
    });
  }

  if (document.querySelector('[data-startup-shell]') !== null) {
    watchStartupStallOnWall({
      document,
      reload: reloadWithCurrentModules,
      autoReloadAttempted: STALL_RELOAD.isSet,
      markAutoReloadAttempted: STALL_RELOAD.set,
      clearAutoReloadAttempted: STALL_RELOAD.clear,
    });
  }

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
}
