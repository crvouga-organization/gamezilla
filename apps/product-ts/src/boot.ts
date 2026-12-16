// @io-wall-ok network build storage

import { hasAnyPriorLocalDatabase } from '@libs/app-root-client-ts/local-db-boot-marker';
import {
  showBrowserStartupFailure,
  startBrowserApplication,
  startupFailureReference,
} from '@libs/app-root-client-ts/start-browser-application';
import { wallOfflineNetworkController } from '@libs/app-root-client-ts/wall-offline-network';
import {
  createWallOfflineHttp,
  evaluateOpeningStagesOnWall,
  refreshStartupModulesOnWall,
  wallCreateId,
  warmLocalDatabase,
  watchStartupStallOnWall,
} from '@libs/app-root-client-ts/wall-startup';
import { technicalKey } from '@libs/product-identity-shared-ts/technical-names';
import { bugReportEndpoint } from '@pkgs/feedback-client-ts/sender';
import { bootBrowserBugReports } from '@pkgs/feedback-client-ts/wall';

export type FreshLandingClick = {
  readonly t: string | null;
  readonly r: string | null;
  readonly l: string;
};

const STARTUP_RECOVERY_KEY = technicalKey('dev-startup-recovery', ':');
const STARTUP_STALL_RELOAD_KEY = technicalKey('startup-stall-reload', ':');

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

export function bootProductApp(
  getPendingClick: () => FreshLandingClick | null = () => null
): void {
  if (hasAnyPriorLocalDatabase()) warmLocalDatabase();
  replayClickAfterReveal(getPendingClick);

  const offline = wallOfflineNetworkController();
  const startupHttp = createWallOfflineHttp(offline, {
    fetch: (input, init) => globalThis.fetch(input, init),
  });

  function startApplication(): Promise<void> {
    return startBrowserApplication({
      load: async () => {
        await evaluateOpeningStagesOnWall(document);
        await import('./main');
      },
      refreshAssets: () => refreshStartupModulesOnWall(document),
      recoveryAttempted: () =>
        sessionStorage.getItem(STARTUP_RECOVERY_KEY) === 'attempted',
      markRecoveryAttempted: () =>
        sessionStorage.setItem(STARTUP_RECOVERY_KEY, 'attempted'),
      clearRecoveryAttempted: () =>
        sessionStorage.removeItem(STARTUP_RECOVERY_KEY),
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
      autoReloadAttempted: () =>
        sessionStorage.getItem(STARTUP_STALL_RELOAD_KEY) === 'attempted',
      markAutoReloadAttempted: () =>
        sessionStorage.setItem(STARTUP_STALL_RELOAD_KEY, 'attempted'),
      clearAutoReloadAttempted: () =>
        sessionStorage.removeItem(STARTUP_STALL_RELOAD_KEY),
    });
  }

  bootBrowserBugReports({
    build: import.meta.env.VITE_COMMIT_HASH ?? 'unknown',
    endpoint: import.meta.env.DEV
      ? '/api/bug-reports'
      : bugReportEndpoint(import.meta.env.VITE_API_URL || location.origin),
    applicationErrorEvent: 'product-crash',
    http: startupHttp,
    startApplication,
  });
}
