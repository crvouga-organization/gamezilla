import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  useSpaceNames,
  useSpacePeople,
} from '@product/spaces-client/use-space-people';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { syncEngineDouble, watchRows } from './sync-engine-double';

function fixture(initial: readonly string[]) {
  const [ids, setIds] = createSignal(initial);
  const listeners = new Set<() => void>();
  const widths: number[] = [];
  let hydrated = false;
  let name = 'Robin';
  const engine = syncEngineDouble({
    watch: watchRows((query) => {
      widths.push(query.values.length);
      return {
        hydrated: () => hydrated,
        rows: () =>
          query.values
            .filter((id) => id !== 'missing')
            .map((id) => ({
              id,
              username: id === 'a' ? name : 'Sam',
              avatar_config: null,
              account_kind: id === 'a' ? 'synthetic' : null,
            })),
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }),
  });
  let people: ReturnType<typeof useSpacePeople> = () => [];
  function Probe() {
    people = useSpacePeople(ids);
    return null;
  }
  const view = render(() => (
    <SyncEngineProvider value={engine}>
      <ModerationProvider rules={shippedModerationRules()}>
        <Probe />
      </ModerationProvider>
    </SyncEngineProvider>
  ));
  return {
    view,
    widths,
    listeners,
    people,
    show(next: string[]) {
      setIds(next);
      flush();
    },
    answer(next: string) {
      hydrated = true;
      name = next;
      for (const notify of listeners) notify();
      flush();
    },
  };
}

test('profile batches follow caller order, retain duplicates and handle missing rows after hydration', () => {
  const sample = fixture(['b', 'a', 'missing', 'a', '']);
  expect(sample.people()).toEqual([]);
  expect(sample.widths).toEqual([3]);
  sample.answer('Robin');
  const people = sample.people();
  expect(people.map((p) => p.id)).toEqual(['b', 'a', 'missing', 'a']);
  expect(people[1]).toMatchObject({ name: 'Robin', bot: true });
  expect(people[2]?.bot).toBe(false);
  sample.answer('Taylor');
  expect(sample.people()[1]?.name).toBe('Taylor');
  expect(sample.people()[0]).toBe(people[0]);
  sample.view.unmount();
  expect(sample.listeners.size).toBe(0);
});

test('profile pages survive reordering and loading more without one watch per person', () => {
  const ids = Array.from({ length: 512 }, (_, i) => String(i));
  const sample = fixture(ids);
  expect(sample.widths).toEqual([128, 128, 128, 128]);
  sample.answer('Robin');
  const reversed = ids.toReversed();
  sample.show(reversed);
  expect(sample.people().map((p) => p.id)).toEqual(reversed);
  expect(sample.widths.length).toBe(4);
  sample.show([...reversed, 'a']);
  expect(sample.widths.length).toBe(5);
  expect(sample.people().at(-1)?.name).toBe('Robin');
  sample.show([]);
  expect(sample.people()).toEqual([]);
  expect(sample.listeners.size).toBe(0);
  sample.view.unmount();
});

function pacedNames() {
  const { clock, timers } = createHarnessClock();
  const [ids, replace] = createSignal(
    Array.from({ length: 640 }, (_, i) => String(i))
  );
  const watches: number[] = [];
  const frame = {
    synchronizedWithPaint: true,
    monotonicNow: clock.now,
    request: () => 1,
    cancel: () => {},
  };
  const engine = syncEngineDouble({
    watch: watchRows((query) => {
      watches.push(query.values.length);
      clock.advance(0.6);
      const hydrated = watches.length !== 3;
      return {
        hydrated: () => hydrated,
        rows: () => query.values.map((id) => ({ id, username: 'Sam' })),
        subscribe: () => () => {},
      };
    }),
  });
  let names: () => ReadonlyMap<string, string> = () => new Map();
  function Probe() {
    names = useSpaceNames(ids, 'together');
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <SyncEngineProvider value={engine}>
        <ModerationProvider rules={shippedModerationRules()}>
          <Probe />
        </ModerationProvider>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();
  return {
    view,
    watches,
    clock,
    names: () => names(),
    nameAgain() {
      replace((current) => [...current]);
      flush();
    },
    clear() {
      replace([]);
      flush();
    },
    async progress() {
      await Promise.resolve();
      clock.advance(81);
      flush();
    },
  };
}

test('large profile reads open in stages and release partial results if one page stalls', async () => {
  const sample = pacedNames();
  try {
    expect(sample.watches.length).toBeLessThan(5);
    for (let i = 0; i < 3; i++) await sample.progress();
    expect(sample.watches).toHaveLength(5);
    expect(sample.names().size).toBe(0);
    sample.clock.advance(251);
    flush();
    expect(sample.names().size).toBe(512);
    sample.clear();
    expect(sample.names().size).toBe(0);
  } finally {
    sample.view.unmount();
  }
  expect(sample.clock.pendingOneShotCount()).toBe(0);
});

test('the same people listed again while their names arrive still get every name', async () => {
  const sample = pacedNames();
  try {
    sample.nameAgain();
    for (let i = 0; i < 3; i++) {
      await sample.progress();
      sample.nameAgain();
    }
    expect(sample.watches).toHaveLength(5);
    sample.clock.advance(251);
    flush();
    expect(sample.names().size).toBe(512);
  } finally {
    sample.view.unmount();
  }
});

test('clearing history search cancels remaining profile batches', async () => {
  const sample = pacedNames();
  try {
    sample.clear();
    const before = sample.watches.length;
    for (let i = 0; i < 3; i++) await sample.progress();
    expect(sample.watches).toHaveLength(before);
    expect(sample.names().size).toBe(0);
  } finally {
    sample.view.unmount();
  }
  expect(sample.clock.pendingOneShotCount()).toBe(0);
});
