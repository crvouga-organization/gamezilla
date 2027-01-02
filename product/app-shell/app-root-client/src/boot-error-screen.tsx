import { useTimers } from '@platform/clock-client/solid';
import { useLogger } from '@platform/logger-client/solid';
import { runWebOpfsRecoveryAndReload } from '@platform/sql-client-sqlite-web-client/recover-in-process';
import {
  isLeaderLostError,
  isRpcTimeoutError,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import { isFullStorageError } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import {
  LOCAL_DATABASE,
  recordLocalDatabaseOpen,
  reportSolidBoundaryError,
} from '@product/app-env-client/browser-boundaries';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { OPFS_WIPE_CHANNEL } from '@product/app-env-client/open-main-sql-client';
import { reloadApp } from '@product/app-root-shared/reload-app';
import { requestBugReport } from '@product/feedback-client/request-bug-report';
import { OpeningContent } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { onSettled, untrack } from 'solid-js';
import { markAppBroken } from './app-broken';
import {
  type LocalDatabaseBootErrorKind,
  LocalDatabaseBootErrorScreenView,
} from './boot-error-screen-view';

export { BOOT_STUCK_MESSAGE } from './boot-error-message';

export function isBootStuckError(error: Error): boolean {
  return (
    isRpcTimeoutError(error) ||
    error.message.includes('did not become ready in time')
  );
}

function isMultiTabOwnerLostError(error: Error): boolean {
  return (
    isLeaderLostError(error) ||
    error.message.includes('E_LEADER_LOST') ||
    error.message.includes('Database owner')
  );
}

function bootErrorKind(error: Error): LocalDatabaseBootErrorKind {
  if (isFullStorageError(error)) return 'full';
  if (isMultiTabOwnerLostError(error)) return 'otherTab';
  if (isBootStuckError(error)) return 'stuck';
  return 'failed';
}

/** Wires `LocalDatabaseBootErrorScreenView` to reload and local recovery. */
export function LocalDatabaseBootErrorScreen(props: {
  readonly error: Error;
}): JSX.Element {
  const env = useOptionalClientEnv();
  const timers = useTimers();
  const log = useLogger('local-database-boot');
  const kind = (): LocalDatabaseBootErrorKind => bootErrorKind(props.error);

  onSettled(() => {
    const failure = untrack(() => props.error);
    recordLocalDatabaseOpen(LOCAL_DATABASE.worker, failure);
    reportSolidBoundaryError(failure);
    if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
      document.dispatchEvent(
        new CustomEvent('product-crash', { detail: failure })
      );
    }
    return markAppBroken();
  });

  const onReset = async (): Promise<void> => {
    try {
      if (env?.resetLocalStorage !== undefined) {
        await env.resetLocalStorage();
        return;
      }
      await runWebOpfsRecoveryAndReload({
        timers,
        logger: log,
        wipeChannel: OPFS_WIPE_CHANNEL,
      });
    } catch (error) {
      log.error('local wipe failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  };

  const onReload = (): void => {
    if (env !== undefined) env.hardReload('/');
    else reloadApp();
  };

  return (
    <OpeningContent>
      <LocalDatabaseBootErrorScreenView
        kind={kind()}
        message={props.error.message}
        onReload={onReload}
        onReset={onReset}
        onReportBug={() => requestBugReport()}
      />
    </OpeningContent>
  );
}
