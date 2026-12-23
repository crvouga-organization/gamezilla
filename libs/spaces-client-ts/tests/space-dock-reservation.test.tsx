import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
  SpaceDockPlace,
  SpaceDockReservationProvider,
  useReportLiveSpaces,
} from '@libs/spaces-client-ts/space-dock-reservation';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { Resume } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import {
  Application,
  Navigation,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  NavigationSession,
  TaskContext,
} from '@pkgs/ui-semantic-client-ts/testing';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, onSettled, Show } from 'solid-js';

afterEach(cleanup);

const KEY = asKeyword('spaces.prefs/had-live-spaces');
const VALUE = asKeyword('spaces.prefs/value');

type Controls = {
  report: (count: number) => void;
  showPill: (shown: boolean) => void;
  navigate: (href: string) => void;
};

function Dock(props: { readonly controls: Controls }): JSX.Element {
  const [shown, setShown] = createSignal(false);
  onSettled(() => {
    props.controls.showPill = setShown;
  });
  return (
    <>
      <Show when={shown()}>
        <Resume
          title="Weekend club"
          detail="live"
          label="Return to Weekend club, live"
          testId={Handles.spaceMiniplayerOpen('space-1')}
          open={() => undefined}
        />
      </Show>
      <SpaceDockPlace />
    </>
  );
}

function DockReservationShell(props: {
  readonly controls: Controls;
  readonly children: JSX.Element;
}): JSX.Element {
  function Reporter(): JSX.Element {
    const router = useRouter();
    props.controls.report = useReportLiveSpaces();
    props.controls.navigate = (href) => router.replace(href);
    return null;
  }
  return (
    <NavigationSession history="memory">
      <SpaceDockReservationProvider>
        <Reporter />
        <Application
          navigation={null}
          status={null}
          account={null}
          notifications={null}
        >
          <Navigation
            scope="workspace"
            routes={[]}
            current={() => false}
            open={() => undefined}
            ongoing={<Dock controls={props.controls} />}
          />
        </Application>
        {props.children}
      </SpaceDockReservationProvider>
    </NavigationSession>
  );
}

async function open(
  options: {
    readonly remembered: boolean;
    readonly pathname?: string;
  },
  kv = new KvImplInMemory()
) {
  const controls: Controls = {
    report: () => undefined,
    showPill: () => undefined,
    navigate: () => undefined,
  };
  const time = createHarnessClock();
  const history = memoryHistory();
  history.set({ value: options.pathname ?? '/profile' });
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => null },
      { path: '/profile', component: () => null },
      { path: '/search', component: () => null },
    ],
  });
  if (options.remembered) await kv.put(KEY, { [VALUE]: true });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <KvProvider value={kv}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <Router>
            {(route) => (
              <DockReservationShell controls={controls}>
                {route.children}
              </DockReservationShell>
            )}
          </Router>
        </TaskContext>
      </KvProvider>
    </ClockProvider>
  ));
  return { kv, controls };
}

const held = (): Element | null =>
  document.querySelector('[data-component="LiveSpacePillReservation"]');

describe('the docked pill row of a live space', () => {
  // regression: nothing-jumps-live-space-pill-arrives-after-first-paint
  test('is held from the first paint when the last read found a live space', async () => {
    await open({ remembered: true });
    await waitFor(() => expect(held()).not.toBeNull());
    const row = held();
    expect(row?.getAttribute('data-placement')).toBe('dock');
    expect(row?.getAttribute('aria-hidden')).toBe('true');
    expect(
      document.querySelector(
        `[data-testid="${Handles.spaceMiniplayerOpen('space-1')}"]`
      )
    ).toBeNull();
  });

  test('is not held for a device that had no live space', async () => {
    await open({ remembered: false });
    flush();
    expect(held()).toBeNull();
  });

  test('is let go when the read finds no live space, and the next opening holds nothing', async () => {
    const { kv, controls } = await open({ remembered: true });
    await waitFor(() => expect(held()).not.toBeNull());
    controls.report(0);
    await waitFor(() => expect(held()).toBeNull());
    await waitFor(async () => expect((await kv.get(KEY))?.[VALUE]).toBe(false));
  });

  test('stays held until the pill itself is there, then gives way to it', async () => {
    const { kv, controls } = await open({ remembered: false });
    controls.report(2);
    await waitFor(async () => expect((await kv.get(KEY))?.[VALUE]).toBe(true));
    controls.showPill(true);
    await waitFor(() =>
      expect(
        document.querySelector('[data-component="LiveSpacePill"]')
      ).not.toBeNull()
    );
    expect(held()).toBeNull();
  });
});

describe('a docked pill row whose live space changes', () => {
  test('a remote stop removes the action without moving the footer', async () => {
    const { kv, controls } = await open({ remembered: false });
    controls.report(1);
    controls.showPill(true);
    await waitFor(() =>
      expect(
        document.querySelector('[data-component="LiveSpacePill"]')
      ).not.toBeNull()
    );
    controls.report(0);
    controls.showPill(false);
    await waitFor(() => expect(held()).not.toBeNull());
    expect(
      document.querySelector('[data-component="LiveSpacePill"]')
    ).toBeNull();
    await waitFor(async () => expect((await kv.get(KEY))?.[VALUE]).toBe(false));
  });

  test('a late saved reservation cannot override an empty live result or leave a stale next launch', async () => {
    const kv = new KvImplInMemory();
    const load = Promise.withResolvers<undefined>();
    const get = kv.get.bind(kv);
    const read = spyOn(kv, 'get').mockImplementationOnce(async (key) => {
      const saved = await get(key);
      await load.promise;
      return saved;
    });
    const { controls } = await open({ remembered: true }, kv);
    controls.report(0);
    flush();
    expect(held()).toBeNull();
    expect(read).toHaveBeenCalledWith(KEY);
    load.resolve(undefined);
    await waitFor(async () => expect((await get(KEY))?.[VALUE]).toBe(false));
    expect(held()).toBeNull();
    read.mockRestore();
  });
});

describe('the docked pill row on the Spaces lobby', () => {
  test('does not reserve a pill row on the Spaces lobby route even when a live space is remembered or reported', async () => {
    const { controls } = await open({ remembered: true, pathname: '/' });
    flush();
    expect(held()).toBeNull();
    controls.report(1);
    flush();
    expect(held()).toBeNull();
  });

  test('releases the reservation on Spaces and restores it on other tabs', async () => {
    const { controls } = await open({ remembered: true, pathname: '/profile' });
    await waitFor(() => expect(held()).not.toBeNull());
    controls.navigate('/');
    flush();
    await waitFor(() => expect(held()).toBeNull());
    controls.navigate('/search');
    flush();
    await waitFor(() => expect(held()).not.toBeNull());
  });

  test('a space stopped while on Spaces does not leave a phantom reservation on another tab', async () => {
    const { kv, controls } = await open({ remembered: false, pathname: '/' });
    controls.report(1);
    await waitFor(async () => expect((await kv.get(KEY))?.[VALUE]).toBe(true));
    expect(held()).toBeNull();
    controls.report(0);
    await waitFor(async () => expect((await kv.get(KEY))?.[VALUE]).toBe(false));
    controls.navigate('/profile');
    flush();
    expect(held()).toBeNull();
  });
});
