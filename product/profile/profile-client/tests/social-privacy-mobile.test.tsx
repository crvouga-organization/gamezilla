import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@platform/secure-storage-client/solid';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import {
  SocialPrivacyScreen,
  SocialPrivacyScreenView,
} from '@product/profile-client/social-privacy-screen';
import {
  DEFAULT_SOCIAL_PRIVACY,
  type SocialPrivacySettings,
} from '@product/profile-shared/social-types';

import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

const PHONE = { width: 414, height: 714 };

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function renderPrivacyPage(page: () => JSX.Element, viewport = PHONE) {
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
      <TaskContext
        viewport={viewport}
        destination={router}
        collection={viewport}
      >
        {page()}
      </TaskContext>
    </ClockProvider>
  ));

  return container;
}

function mountSocialPrivacy(
  viewport = PHONE,
  onPatch: (partial: Partial<SocialPrivacySettings>) => Promise<void> = () =>
    Promise.resolve(),
  loading: () => boolean = () => false
): HTMLElement {
  return renderPrivacyPage(
    () => (
      <SocialPrivacyScreenView
        loading={loading()}
        settings={DEFAULT_SOCIAL_PRIVACY}
        onPatch={onPatch}
        onOpenAccountPrivacy={() => undefined}
      />
    ),
    viewport
  );
}

async function mountConnectedPrivacy(mutate: MutationClient['mutate']) {
  const store = createSecureStorageStore({
    getItem: async () => '08ec5255-3ed5-4d8c-9ad9-bd183cb34448',
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  const empty = [] as const;
  const engine = fakeSyncEngine({
    watch: () => ({
      getSnapshot: () => empty,
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
  });
  const client: MutationClient = {
    query: async () => [],
    mutate,
    drain: async () => undefined,
  };
  renderPrivacyPage(() => (
    <SecureStorageStoreProvider value={store}>
      <SyncEngineProvider value={engine}>
        <MutationClientContext value={client}>
          <SocialPrivacyScreen />
        </MutationClientContext>
      </SyncEngineProvider>
    </SecureStorageStoreProvider>
  ));
  return store;
}

test('two quick privacy edits send only their fields and a refusal rolls back just that switch', async () => {
  const first = Promise.withResolvers<MutateResult>();
  const second = Promise.withResolvers<MutateResult>();
  const changes: unknown[] = [];
  await mountConnectedPrivacy((mutation, args) => {
    changes.push({ name: mutation.name, args });
    return changes.length === 1 ? first.promise : second.promise;
  });
  const privateAccount = screen.getByRole('switch', {
    name: 'Private account',
  });
  const search = screen.getByRole('switch', { name: 'Discoverable in search' });
  privateAccount.click();
  search.click();
  flush();
  expect(changes).toEqual([
    { name: 'updatePrivacySettings', args: { accountPrivate: true } },
    { name: 'updatePrivacySettings', args: { discoverableInSearch: false } },
  ]);
  expect(privateAccount).toHaveAttribute('aria-checked', 'true');
  expect(search).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByText(/Your account is private/)).toBeTruthy();
  first.resolve({ ok: true, mutationId: 'private' });
  second.resolve({ ok: false, failures: [] });
  await waitFor(() => {
    flush();
    expect(search).toHaveAttribute('aria-checked', 'true');
  });
  expect(privateAccount).toHaveAttribute('aria-checked', 'true');
});

test('accepted and pending privacy edits stay with their owner when accounts change', async () => {
  const first = Promise.withResolvers<MutateResult>();
  const second = Promise.withResolvers<MutateResult>();
  let calls = 0;
  const store = await mountConnectedPrivacy(() =>
    ++calls === 1 ? first.promise : second.promise
  );
  const privateAccount = screen.getByRole('switch', {
    name: 'Private account',
  });
  const search = screen.getByRole('switch', { name: 'Discoverable in search' });
  privateAccount.click();
  search.click();
  first.resolve({ ok: true, mutationId: 'private' });
  await first.promise;
  flush();
  expect(privateAccount).toHaveAttribute('aria-checked', 'true');
  expect(search).toHaveAttribute('aria-checked', 'false');
  store.setValue(
    LAST_LOCAL_ACCOUNT_ID_KEY,
    '66acc2b0-2304-46d9-8edc-482c8107a6a0'
  );
  flush();
  expect(privateAccount).toHaveAttribute('aria-checked', 'false');
  expect(search).toHaveAttribute('aria-checked', 'true');
  second.resolve({ ok: true, mutationId: 'search' });
  await second.promise;
  flush();
  expect(search).toHaveAttribute('aria-checked', 'true');
});

test('privacy controls wait for the saved settings before allowing edits', () => {
  const [loading, setLoading] = createSignal(true);
  const onPatch = mock(() => Promise.resolve());
  mountSocialPrivacy(PHONE, onPatch, loading);
  expect(screen.queryAllByRole('switch')).toHaveLength(0);
  expect(screen.getByText('Loading your privacy settings…')).toBeTruthy();
  setLoading(false);
  flush();
  expect(
    screen.getByRole('link', { name: /^Account privacy/ })
  ).toHaveAttribute('href', '/profile/privacy');
  screen.getByRole('switch', { name: 'Private account' }).click();
  expect(onPatch).toHaveBeenCalledWith({ accountPrivate: true });
});

function textColumnOf(control: Element): Element | null | undefined {
  const row = control.closest('[data-component="MenuRow"]');
  return row?.querySelector('.textRowTitle')?.parentElement;
}

test('switches sit in settings rows whose text column shrinks, so they stay inside the phone viewport', () => {
  const onPatch = mock(() => Promise.resolve());
  mountSocialPrivacy(PHONE, onPatch);
  const toggles = [
    'Private account',
    'Discoverable in search',
    'Appear in friend recommendations',
  ];

  for (const label of toggles) {
    const control = screen.getByRole('switch', { name: label });
    const column = textColumnOf(control);
    expect(column?.textContent).toContain(label);
    expect(column?.classList.contains('min-w-0')).toBe(true);
    expect(column?.classList.contains('flex-1')).toBe(true);
    expect(column?.contains(control)).toBe(false);
  }

  screen.getByRole('switch', { name: 'Private account' }).click();
  expect(onPatch).toHaveBeenCalledWith({ accountPrivate: true });
});

test('each dropdown stacks under its title inside a settings row, as the Appearance row does', () => {
  mountSocialPrivacy(PHONE);
  const selects = [
    'Profile details',
    'Location detail',
    'Activity feed',
    'Friends list',
    'Match history',
    'Stats & leaderboards',
    'Live spaces & online status',
    'Friend requests',
    'Space invites',
  ];

  for (const label of selects) {
    const value = label === 'Location detail' ? 'Hidden' : 'Everyone';
    const trigger = screen.getByRole('button', { name: `${label} ${value}` });
    expect(trigger.getAttribute('aria-label')).toBe(label);
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    const column = textColumnOf(trigger);
    expect(column?.querySelector('.textRowTitle')?.textContent).toBe(label);
    expect(column?.contains(trigger)).toBe(true);
    expect(column?.classList.contains('min-w-0')).toBe(true);
  }
});

test('the page is a settings page: groups are labelled above their rows, never titled inside a card', () => {
  const container = mountSocialPrivacy(PHONE);
  expect(container.querySelector('[data-component="Card"]')).toBeNull();
  const labels = [
    ...container.querySelectorAll(
      'h2.textSectionLabel, h3.textSectionLabel, h4.textSectionLabel'
    ),
  ].map((heading) => heading.textContent);
  expect(labels).toEqual([
    'Your account',
    'What people see',
    'Who can reach you',
    'Your data',
  ]);
});
