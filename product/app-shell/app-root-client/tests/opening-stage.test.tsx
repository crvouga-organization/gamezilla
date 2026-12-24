import { expect, test } from 'bun:test';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { AppProvidersOuter } from '@product/app-root-client/app-providers';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { LocalIdentityProvider } from '@product/app-root-client/identity-context';
import ReadyEngineTree from '@product/app-root-client/sync-engine-ready-tree';
import { SyncStatusRoot } from '@product/app-root-client/sync-status-context';
import { defineSubClient } from '@product/app-module-client/client';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { composeSubs } from '@product/app-module-shared/compose';
import { i18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { Observation } from '@platform/ui-evidence-client/testing';
import {
  BrowserOpening,
  OpeningContent,
  OpeningStage,
  OpeningStep,
} from '@product/ui-shell-client/opening';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { clientEnvDouble } from './client-env-double';
import { syncEngineDouble } from './sync-engine-double';

function heldFrames() {
  const waiting: Array<(timestampMs: number) => void> = [];
  return {
    request: (callback: (timestampMs: number) => void) =>
      waiting.push(callback),
    cancel: () => {},
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

async function drain(): Promise<void> {
  for (let step = 0; step < 4; step++) await Promise.resolve();
}

function openDocument() {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  const root = document.createElement('div');
  document.body.append(shell, root);
  const time = createHarnessClock();
  const frames = heldFrames();
  const view = render(
    () => (
      <BrowserOpening root={root} timers={time.timers} frames={frames}>
        <OpeningContent>
          <Observation>Spaces</Observation>
          <OpeningStage>
            <Observation subject="navigation">Tabs</Observation>
          </OpeningStage>
          <OpeningStage>
            <Observation>Directory</Observation>
          </OpeningStage>
        </OpeningContent>
      </BrowserOpening>
    ),
    { container: root }
  );
  const nextTask = (): void => {
    flush();
    time.clock.advance(0);
    flush();
  };
  const dispose = (): void => {
    view.unmount();
    shell.remove();
    root.remove();
  };
  return { shell, root, frames, nextTask, dispose };
}

test('sibling stages share the next paint and the opening waits for both', async () => {
  const opening = openDocument();
  try {
    opening.nextTask();
    expect(opening.root.querySelector('nav')).toBeNull();
    expect(opening.root.textContent).not.toContain('Directory');
    expect(opening.shell.isConnected).toBe(true);
    await drain();
    opening.frames.paint();
    opening.nextTask();
    await drain();
    opening.nextTask();
    expect(opening.root.querySelector('nav')?.textContent).toBe('Tabs');
    expect(opening.root.textContent).toContain('Directory');
    opening.nextTask();
    expect(opening.shell.isConnected).toBe(false);
  } finally {
    opening.dispose();
  }
});

// regression: opening-steps-run-back-to-back-in-one-frame
test('each step waits for the one before it to be painted', async () => {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  const root = document.createElement('div');
  document.body.append(shell, root);
  const time = createHarnessClock();
  const frames = heldFrames();
  const view = render(
    () => (
      <BrowserOpening root={root} timers={time.timers} frames={frames}>
        <OpeningStep>
          <Observation>Session</Observation>
          <OpeningStep>
            <Observation>Directory</Observation>
          </OpeningStep>
        </OpeningStep>
        <OpeningStep>
          <Observation subject="navigation">Tabs</Observation>
        </OpeningStep>
      </BrowserOpening>
    ),
    { container: root }
  );
  const runQueued = async (): Promise<void> => {
    for (let task = 0; task < 4; task++) {
      await drain();
      flush();
      time.clock.advance(0);
      flush();
    }
  };
  try {
    await runQueued();
    expect(root.textContent).toBe('');
    frames.paint();
    await runQueued();
    expect(root.textContent).toBe('Session');
    frames.paint();
    await runQueued();
    expect(root.textContent).toBe('SessionTabs');
    frames.paint();
    await runQueued();
    expect(root.textContent).toBe('SessionDirectoryTabs');
  } finally {
    view.unmount();
    shell.remove();
    root.remove();
  }
});

test('without an opening the children mount at once', () => {
  const view = render(() => (
    <OpeningStage>
      <Observation subject="navigation">Tabs</Observation>
    </OpeningStage>
  ));
  try {
    expect(view.container.textContent).toBe('Tabs');
  } finally {
    view.unmount();
  }
});

function ReadyEngineFixture(props: {
  readonly env: ReturnType<typeof clientEnvDouble>;
  readonly onSessionMount: () => void;
}): JSX.Element {
  const syncEnginePool = createAppSyncEnginePool({
    loadMutations: () => Promise.resolve({}),
  });
  const sub = defineSubClient({
    name: 'test-session',
    routes: [],
    session: (inner: { readonly children: JSX.Element }) => {
      props.onSessionMount();
      return <>{inner.children}</>;
    },
  });
  const engine = syncEngineDouble({
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
  });
  return (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={props.env.clock} timers={props.env.timers}>
        <AppPreferences kv={props.env.kv} motion={props.env.motion}>
          <ClientEnvProvider env={props.env} syncEnginePool={syncEnginePool}>
            <AppCompositionProvider
              value={{
                clients: composeSubClients([sub]),
                loadApp: () => Promise.reject(new Error('unused')),
              }}
            >
              <AppProvidersOuter embedded>
                <SyncStatusRoot>
                  <LocalIdentityProvider>
                    <ReadyEngineTree
                      ready={{
                        engine,
                        registry: {},
                        turnGames: composeSubs([]).turnGames,
                      }}
                      userId="alice"
                      deviceId="device-1"
                      paintReady={() => true}
                      localDbReady={() => false}
                    >
                      <Observation testId="routed-child">Spaces</Observation>
                    </ReadyEngineTree>
                  </LocalIdentityProvider>
                </SyncStatusRoot>
              </AppProvidersOuter>
            </AppCompositionProvider>
          </ClientEnvProvider>
        </AppPreferences>
      </ClockProvider>
    </I18nProvider>
  );
}

function mountReadyEngineOpening() {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  const root = document.createElement('div');
  document.body.append(shell, root);
  const time = createHarnessClock();
  const frames = heldFrames();
  const env = clientEnvDouble({
    clock: time.clock,
    timers: time.timers,
    server: async () => Response.json({}),
  });
  let sessionMounted = false;
  const [showReady, setShowReady] = createSignal(false);
  const view = render(
    () => (
      <BrowserOpening root={root} timers={time.timers} frames={frames}>
        <OpeningContent>
          {showReady() ? (
            <ReadyEngineFixture
              env={env}
              onSessionMount={() => {
                sessionMounted = true;
              }}
            />
          ) : null}
        </OpeningContent>
      </BrowserOpening>
    ),
    { container: root }
  );
  return {
    shell,
    root,
    frames,
    sessionMounted: () => sessionMounted,
    activate: () => setShowReady(true),
    settle: async (): Promise<void> => {
      for (let task = 0; task < 4; task++) {
        await drain();
        flush();
        time.clock.advance(0);
        flush();
      }
    },
    dispose: () => {
      view.unmount();
      shell.remove();
      root.remove();
    },
  };
}

test('after the cold shell reveals, ReadyEngineTree stages session providers and children on separate paints', async () => {
  const harness = mountReadyEngineOpening();
  try {
    await harness.settle();
    expect(harness.shell.isConnected).toBe(false);

    harness.activate();
    await harness.settle();
    expect(harness.sessionMounted()).toBe(false);
    expect(
      harness.root.querySelector('[data-testid="routed-child"]')
    ).toBeNull();

    harness.frames.paint();
    await harness.settle();
    expect(harness.sessionMounted()).toBe(true);
    expect(
      harness.root.querySelector('[data-testid="routed-child"]')
    ).toBeNull();

    harness.frames.paint();
    await harness.settle();
    expect(
      harness.root.querySelector('[data-testid="routed-child"]')
    ).toBeTruthy();
  } finally {
    harness.dispose();
  }
});
