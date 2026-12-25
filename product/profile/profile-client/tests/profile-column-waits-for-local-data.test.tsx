import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { Observation } from '@platform/ui-evidence-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { storedText } from '@product/moderation-shared/user-written';
import {
  useProfileColumn,
  useProfileUsername,
} from '@product/profile-client/use-profile-column';
import { UserUsername } from '@product/profile-client/user-username';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { profileRowSyncEngine } from './profile-row-sync-engine';

afterEach(cleanup);

const PERSON = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
const PROFILE_ROW = {
  id: PERSON,
  created_at: null,
  username: 'alice',
  username_changed_at: null,
  avatar_config: null,
  account_kind: 'synthetic',
};

function slowProfileRead() {
  let hydrated = false;
  let watches = 0;
  const listeners = new Set<() => void>();
  const engine = profileRowSyncEngine({
    getSnapshot: () => (hydrated ? [PROFILE_ROW] : []),
    getHydrated: () => hydrated,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onWatch: () => {
      watches += 1;
    },
  });
  return {
    engine,
    watches: () => watches,
    subscriptions: () => listeners.size,
    answer: () => {
      hydrated = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function Probe() {
  const username = useProfileUsername(() => PERSON);
  const kind = useProfileColumn(() => PERSON, 'accountKind');
  return (
    <>
      <Observation testId="username-loading">
        {String(username.isLoading())}
      </Observation>
      <Observation testId="username">
        {storedText(username.value()) ?? 'none'}
      </Observation>
      <Observation testId="kind-loading">
        {String(kind.isLoading())}
      </Observation>
      <Observation testId="kind">{kind.value() ?? 'none'}</Observation>
    </>
  );
}

test('a profile column reports loading until the local profile row answers, then its value', async () => {
  const device = slowProfileRead();
  render(() => (
    <SyncEngineProvider value={device.engine}>
      <Probe />
    </SyncEngineProvider>
  ));
  await waitFor(() => expect(device.watches()).toBeGreaterThan(0));
  expect(screen.getByTestId('username-loading').textContent).toBe('true');
  expect(screen.getByTestId('kind-loading').textContent).toBe('true');
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('username').textContent).toBe('alice')
  );
  expect(screen.getByTestId('username-loading').textContent).toBe('false');
  expect(screen.getByTestId('kind').textContent).toBe('synthetic');
  expect(screen.getByTestId('kind-loading').textContent).toBe('false');
});

test('a username and its automation badge share one live profile read', () => {
  const device = slowProfileRead();
  const view = renderWithI18n(() => (
    <SyncEngineProvider value={device.engine}>
      <ModerationProvider rules={shippedModerationRules()}>
        <UserUsername profileId={PERSON} />
      </ModerationProvider>
    </SyncEngineProvider>
  ));
  device.answer();
  expect(screen.getByText('@alice')).toBeDefined();
  expect(screen.getByTestId(`account-automation-${PERSON}`)).toBeDefined();
  expect(device.watches()).toBe(1);
  expect(device.subscriptions()).toBe(1);
  view.unmount();
  expect(device.subscriptions()).toBe(0);
});
