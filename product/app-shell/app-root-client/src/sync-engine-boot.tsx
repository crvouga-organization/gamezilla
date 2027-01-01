import { deferredComponent } from '@platform/async-client/deferred-component';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { warmWebSqlClient } from '@platform/sql-client-sqlite-web-client/warm-web-sql-client';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { AfterFirstScreenShown } from './after-first-screen-idle';
import { AppUpdateRequiredBanner } from './app-update-required';
import { BootLoadingShell } from './boot-loading-shell';
import {
  createDeferredSyncEngine,
  localDbReadiness,
} from './deferred-sync-engine';
import { useAppHost } from './embedded-app-context';
import { IdentityBootPending } from './identity-boot-pending';
import { useLocalIdentity } from './identity-context';
import {
  hasPriorLocalDatabase,
  markLocalDatabaseReady,
} from './local-db-boot-marker';
import { SignedOutBoot } from './signed-out-boot';
import ReadyEngineTree, {
  type BootSignIn,
  useBootSignIn,
} from './sync-engine-ready-tree';
import { behindNextPaint } from './turn-gap';
import { useSyncEngineBootViews } from './use-sync-engine-boot-views';

const LocalDatabaseBootErrorScreen = deferredComponent(
  () => import('./boot-error-screen'),
  'LocalDatabaseBootErrorScreen'
);

function wireDeferredSyncLifecycle(args: {
  readonly userId: string;
  readonly deferred: ReturnType<typeof createDeferredSyncEngine>;
  readonly views: ReturnType<typeof useSyncEngineBootViews>;
}): void {
  createSteadyEffect(args.views.ready, (ready) => {
    if (ready === null) return;
    markLocalDatabaseReady(args.userId);
    args.deferred.attach(ready);
  });
  createSteadyEffect(
    () => args.views.bootError() ?? args.views.stuckError(),
    (error) => {
      if (error !== null) args.deferred.fail(error);
    }
  );
}

function SyncEngineBootTrigger(props: {
  readonly active: boolean;
  readonly onOpen: () => void;
}): JSX.Element {
  const timers = useTimers();
  const { frame } = useClientEnv();
  const openInTurns = (): void => {
    warmWebSqlClient();
    void behindNextPaint(timers, frame).then(() => props.onOpen());
  };
  return (
    <Show when={props.active}>
      <AfterFirstScreenShown
        timers={timers}
        frame={frame}
        onDue={openInTurns}
      />
    </Show>
  );
}

function SyncEngineBootWithUser(props: {
  readonly userId: string;
  readonly deviceId: string;
  readonly signIn: BootSignIn;
  readonly children: JSX.Element;
}): JSX.Element {
  const host = useAppHost();
  const immediateFreshPaint = untrack(
    () =>
      host.opensDatabaseBehindScreen &&
      !props.signIn.signedOut() &&
      !hasPriorLocalDatabase(props.userId)
  );
  const [signingIn, setSigningIn] = createSignal(false);
  const [bootEnabled, setBootEnabled] = createSignal(!immediateFreshPaint);
  const deferred = immediateFreshPaint ? createDeferredSyncEngine() : null;
  const views = useSyncEngineBootViews({
    userId: () => props.userId,
    enabled: bootEnabled,
  });

  const failure = () => views.bootError() ?? views.stuckError();
  const temporary = () => views.ready()?.engine.temporaryStorage === true;
  if (deferred !== null) {
    wireDeferredSyncLifecycle({
      userId: untrack(() => props.userId),
      deferred,
      views,
    });
  } else {
    createSteadyEffect(views.ready, (ready) => {
      if (ready !== null) markLocalDatabaseReady(props.userId);
    });
  }

  return (
    <>
      <SyncEngineBootTrigger
        active={deferred !== null && !bootEnabled()}
        onOpen={() => setBootEnabled(true)}
      />
      <Switch fallback={<BootLoadingShell />}>
        <Match
          when={
            props.signIn.signedOut() && (views.ready() === null || signingIn())
          }
        >
          <SignedOutBoot
            signIn={props.signIn}
            failed={failure() !== null}
            onSigningIn={setSigningIn}
          />
        </Match>
        <Match when={failure()} keyed>
          {(error) => <LocalDatabaseBootErrorScreen error={error} />}
        </Match>
        <Match when={deferred !== null ? deferred.ready : views.ready()} keyed>
          {(value) => (
            <ReadyEngineTree
              ready={value}
              signIn={props.signIn}
              userId={props.userId}
              deviceId={props.deviceId}
              paintReady={() => deferred !== null || views.ready() === value}
              localDbReady={localDbReadiness(deferred, views.ready)}
            >
              <AppUpdateRequiredBanner temporaryStorage={temporary()} />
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
  const signIn = useBootSignIn();
  const bound = createMemo(() => {
    const userId = identity.userId();
    const deviceId = identity.deviceId();
    return userId !== null && deviceId !== null ? { userId, deviceId } : null;
  });
  return (
    <Show when={bound()} fallback={<IdentityBootPending />} keyed>
      {(ids) => (
        <SyncEngineBootWithUser
          userId={ids.userId}
          deviceId={ids.deviceId}
          signIn={signIn}
        >
          {props.children}
        </SyncEngineBootWithUser>
      )}
    </Show>
  );
}
