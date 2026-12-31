import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { profilesByIds } from '@product/profile-shared/profiles-by-ids-query';
import { render } from '@solidjs/testing-library';
import fc from 'fast-check';
import { createSignal, flush, Show } from 'solid-js';
import {
  mountProfileSubscriptions,
  subscriptionEngine,
} from './profile-subscription-probe';

function profileIds(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `person-${String(index).padStart(4, '0')}`
  );
}

test('a list opens only its final profile pages and retains full pages on prepend', () => {
  const initial = profileIds(401);
  const [wanted, setWanted] = createSignal(initial);
  const probe = mountProfileSubscriptions(wanted, 'per-row');
  try {
    expect(probe.activeIds()).toEqual(initial);
    expect(probe.subscriptions.length).toBe(3);
    setWanted(['alice', ...initial]);
    flush();
    expect(probe.activeIds()).toEqual(['alice', ...initial]);
    expect(probe.subscriptions.length).toBe(4);
    setWanted(initial.slice(1));
    flush();
    expect(probe.activeIds()).toEqual(initial.slice(1));
    expect(probe.subscriptions.length).toBe(5);
    setWanted([]);
    flush();
    expect(probe.activeIds()).toEqual([]);
    expect(probe.subscriptions.length).toBe(5);
  } finally {
    probe.unmount();
  }
});

test('new callers share a settled page even after its first caller leaves', async () => {
  const { engine, subscriptions: opens } = subscriptionEngine();
  const [first, setFirst] = createSignal(true);
  const [second, setSecond] = createSignal(false);
  const [id, setId] = createSignal('alice');
  let settled = () => false;
  function Caller() {
    settled = useSyncedProfiles(() => [id()]);
    return null;
  }
  const view = render(() => (
    <SyncEngineProvider value={engine}>
      <Show when={first()}>
        <Caller />
      </Show>
      <Show when={second()}>
        <Caller />
      </Show>
    </SyncEngineProvider>
  ));
  try {
    await Promise.resolve();
    flush();
    expect(settled()).toBe(true);
    setSecond(true);
    flush();
    expect(settled()).toBe(true);
    expect(opens).toHaveLength(1);
    setFirst(false);
    flush();
    setId('bob');
    flush();
    expect(settled()).toBe(false);
    setId('alice');
    flush();
    expect(settled()).toBe(false);
    await Promise.resolve();
    flush();
    expect(settled()).toBe(true);
    expect(opens).toHaveLength(3);
  } finally {
    view.unmount();
  }
});

test('keeps the 201st requested profile subscribed', async () => {
  // regression: profile-subscriptions-truncate-large-lists
  const wanted = profileIds(201);
  const probe = mountProfileSubscriptions(() => wanted);
  try {
    expect(probe.activeIds()).toEqual(wanted);
    const schema = profilesByIds.params;
    if (schema === undefined) throw new Error('Missing profile query schema');
    for (const subscription of probe.subscriptions) {
      const result = await schema['~standard'].validate(subscription.params);
      expect(result.issues).toBeUndefined();
    }
  } finally {
    probe.unmount();
  }
  expect(probe.activeIds()).toEqual([]);
});

test('updates the complete set and releases every former subscription', () => {
  const initial = profileIds(401);
  const [wanted, setWanted] = createSignal<readonly string[]>(initial);
  const probe = mountProfileSubscriptions(wanted);
  try {
    expect(probe.activeIds()).toEqual(initial);
    const count = probe.subscriptions.length;
    setWanted([...initial.toReversed(), initial[0] ?? '', '']);
    flush();
    expect(probe.subscriptions).toHaveLength(count);
    setWanted(['person-0400', 'person-0401', 'person-0401', '']);
    flush();
    expect(probe.activeIds()).toEqual(['person-0400', 'person-0401']);
    expect(probe.subscriptions.slice(0, count).every((sub) => sub.closed)).toBe(
      true
    );
    setWanted([]);
    flush();
    expect(probe.activeIds()).toEqual([]);
  } finally {
    probe.unmount();
  }
});

test('retains every distinct requested profile within the existing query bound', async () => {
  await assertProperty(
    'profile subscriptions cover all requested identifiers',
    fc.asyncProperty(
      fc.array(fc.integer({ min: 0, max: 9999 }), {
        minLength: 180,
        maxLength: 450,
      }),
      async (values) => {
        const ids = values.map((value) => `person-${value}`);
        const wanted = [...new Set(ids)].sort();
        const probe = mountProfileSubscriptions(() => ids);
        try {
          expect(probe.activeIds()).toEqual(wanted);
          const schema = profilesByIds.params;
          if (schema === undefined)
            throw new Error('Missing profile query schema');
          for (const subscription of probe.subscriptions) {
            const result = await schema['~standard'].validate(
              subscription.params
            );
            expect(result.issues).toBeUndefined();
          }
        } finally {
          probe.unmount();
        }
        expect(probe.activeIds()).toEqual([]);
      }
    )
  );
});

test('coalesces concurrent callers on the same engine and releases cleanly on unmount', () => {
  const { engine, subscriptions: opened } = subscriptionEngine();
  function Caller(props: { readonly ids: readonly string[] }) {
    useSyncedProfiles(() => props.ids);
    return null;
  }
  const [showFirst, setShowFirst] = createSignal(true);
  const [showSecond, setShowSecond] = createSignal(true);
  const view = render(() => (
    <SyncEngineProvider value={engine}>
      <Show when={showFirst()}>
        <Caller ids={['alice', 'bob']} />
      </Show>
      <Show when={showSecond()}>
        <Caller ids={['bob', 'carol']} />
      </Show>
    </SyncEngineProvider>
  ));
  try {
    expect(opened.filter((s) => !s.closed).map((s) => s.ids)).toEqual([
      ['alice', 'bob', 'carol'],
    ]);
    setShowFirst(false);
    flush();
    expect(opened.filter((s) => !s.closed).map((s) => s.ids)).toEqual([
      ['bob', 'carol'],
    ]);
    setShowSecond(false);
    flush();
    expect(opened.filter((s) => !s.closed)).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('a person opened on purpose is asked for again, also when a list already holds them', async () => {
  const { engine, subscriptions: opens } = subscriptionEngine();
  const [opened, setOpened] = createSignal(false);
  function List() {
    useSyncedProfiles(() => ['alice']);
    return null;
  }
  function Person() {
    useSyncedProfiles(() => ['alice'], { asksAgain: true });
    return null;
  }
  const view = render(() => (
    <SyncEngineProvider value={engine}>
      <List />
      <Show when={opened()}>
        <Person />
      </Show>
    </SyncEngineProvider>
  ));
  try {
    await Promise.resolve();
    flush();
    expect(opens.map(({ asksAgain }) => asksAgain)).toEqual([false]);
    setOpened(true);
    flush();
    expect(opens.map(({ ids, asksAgain }) => [ids, asksAgain])).toEqual([
      [['alice'], false],
      [['alice'], true],
    ]);
    expect(opens[0]?.closed).toBe(false);
    expect(opens[1]?.closed).toBe(true);
  } finally {
    view.unmount();
  }
});
