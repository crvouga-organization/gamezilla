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
import {
  Application,
  Navigation,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

const KEY = asKeyword('spaces.prefs/had-live-spaces');
const VALUE = asKeyword('spaces.prefs/value');

type Controls = {
  report: (count: number) => void;
  showPill: (shown: boolean) => void;
};

function Dock(props: { readonly controls: Controls }): JSX.Element {
  const [shown, setShown] = createSignal(false);
  props.controls.showPill = setShown;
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

async function open(
  options: { readonly remembered: boolean },
  kv = new KvImplInMemory()
) {
  const controls: Controls = {
    report: () => undefined,
    showPill: () => undefined,
  };
  function Reporter(): JSX.Element {
    controls.report = useReportLiveSpaces();
    return null;
  }
  const time = createHarnessClock();
  if (options.remembered) await kv.put(KEY, { [VALUE]: true });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <KvProvider value={kv}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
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
                ongoing={<Dock controls={controls} />}
              />
            </Application>
          </SpaceDockReservationProvider>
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
    const load = Promise.withResolvers<void>();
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
    load.resolve();
    await waitFor(async () => expect((await get(KEY))?.[VALUE]).toBe(false));
    expect(held()).toBeNull();
    read.mockRestore();
  });
});
