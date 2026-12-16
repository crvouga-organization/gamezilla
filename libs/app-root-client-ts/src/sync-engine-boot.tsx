import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { warmWebSqlClient } from '@pkgs/sql-client-sqlite-web-client-ts/warm-web-sql-client';
import { AfterReveal } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { BootLoadingShell } from './boot-loading-shell';
import { createDeferredSyncEngine } from './deferred-sync-engine';
import { useAppHost } from './embedded-app-context';
import { IdentityBootPending } from './identity-boot-pending';
import { useLocalIdentity } from './identity-context';
import {
  hasPriorLocalDatabase,
  markLocalDatabaseReady,
} from './local-db-boot-marker';
import ReadyEngineTree from './sync-engine-ready-tree';
import { useSyncEngineBootViews } from './use-sync-engine-boot-views';

const LocalDatabaseBootErrorScreen = deferredComponent(
  () => import('./boot-error-screen'),
  'LocalDatabaseBootErrorScreen'
);

const POST_REVEAL_BOOT_DELAY_MS = 60_000;

function wireDeferredSyncLifecycle(args: {
  readonly userId: string;
  readonly deferred: ReturnType<typeof createDeferredSyncEngine>;
  readonly views: ReturnType<typeof useSyncEngineBootViews>;
}): void {
  createEffect(args.views.ready, (ready) => {
    if (ready === null) return;
    markLocalDatabaseReady(args.userId);
    args.deferred.attach(ready);
  });
  createEffect(
    () => args.views.bootError() ?? args.views.stuckError(),
    (error) => {
      if (error !== null) args.deferred.fail(error);
    }
  );
}

function SyncEngineBootTrigger(props: {
  readonly active: boolean;
  readonly onDue: () => void;
}): JSX.Element {
  const timers = useTimers();
  return (
    <Show when={props.active}>
      <AfterReveal
        timers={timers}
        delayMs={POST_REVEAL_BOOT_DELAY_MS}
        immediateEvent="app:prefetch-now"
        onDue={props.onDue}
      />
    </Show>
  );
}

function SyncEngineBootWithUser(props: {
  readonly userId: string;
  readonly deviceId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const host = useAppHost();
  const immediateFreshPaint = untrack(
    () => host.documentHistory && !hasPriorLocalDatabase(props.userId)
  );
  const [bootEnabled, setBootEnabled] = createSignal(!immediateFreshPaint);
  const deferred = immediateFreshPaint ? createDeferredSyncEngine() : null;
  const views = useSyncEngineBootViews({
    userId: () => props.userId,
    enabled: bootEnabled,
  });

  if (deferred !== null) {
    wireDeferredSyncLifecycle({
      userId: untrack(() => props.userId),
      deferred,
      views,
    });
  } else {
    createEffect(views.ready, (ready) => {
      if (ready !== null) markLocalDatabaseReady(props.userId);
    });
  }

  return (
    <>
      <SyncEngineBootTrigger
        active={deferred !== null && !bootEnabled()}
        onDue={() => {
          warmWebSqlClient();
          setBootEnabled(true);
        }}
      />
      <Switch fallback={<BootLoadingShell />}>
        <Match when={views.bootError()} keyed>
          {(error) => <LocalDatabaseBootErrorScreen error={error} />}
        </Match>
        <Match when={views.stuckError()} keyed>
          {(error) => <LocalDatabaseBootErrorScreen error={error} />}
        </Match>
        <Match when={deferred !== null ? deferred.ready : views.ready()} keyed>
          {(value) => (
            <ReadyEngineTree
              ready={value}
              userId={props.userId}
              deviceId={props.deviceId}
              paintReady={() => deferred !== null || views.ready() === value}
              localDbReady={() => deferred === null || views.ready() === value}
            >
              {props.children}
            </ReadyEngineTree>
          )}
        </Match>
      </Switch>
    </>
  );
}

export function SyncEngineBoot(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const identity = useLocalIdentity();
  const bound = createMemo(() => {
    const userId = identity.userId();
    const deviceId = identity.deviceId();
    return userId !== null && deviceId !== null ? { userId, deviceId } : null;
  });
  return (
    <Show when={bound()} fallback={<IdentityBootPending />} keyed>
      {(ids) => (
        <SyncEngineBootWithUser userId={ids.userId} deviceId={ids.deviceId}>
          {props.children}
        </SyncEngineBootWithUser>
      )}
    </Show>
  );
}
