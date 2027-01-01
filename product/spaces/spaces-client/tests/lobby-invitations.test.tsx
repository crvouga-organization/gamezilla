import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { useLobbyInvitations } from '@product/spaces-client/use-lobby-invitations';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

function invitationReads() {
  const calls: string[] = [];
  const released: string[] = [];
  const [pending, setPending] = createSignal(false);
  const engine = syncEngineDouble({
    watch: watchRows(() => ({
      rows: () => (pending() ? [{ space_id: 'space-a' }] : []),
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    subscribeQuery(name, params, options) {
      expect(params).toEqual({});
      expect(options?.asksAgain).toBe(true);
      calls.push(name);
      return {
        ...settledQuerySubscription(),
        unsubscribe: () => {
          released.push(name);
        },
      };
    },
  });
  return { engine, calls, released, setPending };
}

function mountInvitations() {
  const [account, setAccount] = createSignal<string | null>('member');
  const time = createHarnessClock();
  const lifecycle = createControllableLifecycle();
  const reads = invitationReads();
  const [visible, setVisible] = createSignal(true);
  function Lobby() {
    useLobbyInvitations(() => (visible() ? account() : null));
    return null;
  }
  const view = render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <AppLifecycleProvider value={lifecycle.lifecycle}>
        <SyncEngineProvider value={reads.engine}>
          <Lobby />
        </SyncEngineProvider>
      </AppLifecycleProvider>
    </ClockProvider>
  ));
  const pass = (ms: number) => {
    flush();
    time.clock.advance(ms);
    flush();
  };
  return {
    ...reads,
    ...lifecycle,
    setAccount,
    setVisible,
    pass,
    leave: view.unmount,
  };
}

test('a lobby visit checks membership once and only requests missing invitation details', () => {
  const { calls, released, pass, setPending } = mountInvitations();
  pass(1_000);
  expect(calls).toEqual(['mySpaceUsers']);
  pass(60 * 60_000);
  expect(calls).toEqual(['mySpaceUsers']);
  setPending(true);
  pass(0);
  expect(calls).toEqual(['mySpaceUsers', 'mySpaces']);
  setPending(false);
  pass(60_000);
  expect(calls).toEqual(['mySpaceUsers', 'mySpaces']);
  expect(released).toEqual(calls);
});

test('leaving immediately, hiding or going offline cancels the lobby check', () => {
  const { calls, pass, setVisible, setForeground, setOnline, leave } =
    mountInvitations();
  pass(0);
  setVisible(false);
  pass(1_000);
  setVisible(true);
  pass(0);
  setForeground(false);
  pass(1_000);
  setOnline(false);
  setForeground(true);
  pass(1_000);
  expect(calls).toEqual([]);
  setOnline(true);
  pass(1_000);
  expect(calls).toEqual(['mySpaceUsers']);
  setVisible(false);
  pass(0);
  setVisible(true);
  pass(0);
  leave();
  pass(1_000);
  expect(calls).toEqual(['mySpaceUsers']);
});

test('a signed-out lobby never refreshes account memberships or invitation details', () => {
  const { calls, pass, setAccount, setPending } = mountInvitations();
  pass(0);
  setAccount(null);
  setPending(true);
  pass(1_000);
  expect(calls).toEqual([]);
});

test('a membership received while the lobby is hidden waits for the next visit', () => {
  const { calls, pass, setVisible, setPending } = mountInvitations();
  setVisible(false);
  pass(0);
  setPending(true);
  pass(1_000);
  expect(calls).toEqual([]);
  setVisible(true);
  pass(0);
  expect(calls).toEqual(['mySpaces']);
  setPending(false);
  pass(1_000);
  expect(calls).toEqual(['mySpaces', 'mySpaceUsers']);
});
