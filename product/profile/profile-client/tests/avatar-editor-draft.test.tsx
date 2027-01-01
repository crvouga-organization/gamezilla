import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import {
  createSecureStorageStore,
  SecureStorageStoreProvider,
} from '@platform/secure-storage-client/solid';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { AvatarEditorScreen } from '@product/profile-client/avatar-editor-screen';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

const first = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';
const second = '88ec5255-3ed5-4d8c-9ad9-bd183cb34448';

async function openStudio() {
  const store = createSecureStorageStore({
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, first);
  const empty = () => ({
    getSnapshot: () => [],
    getHydrated: () => true,
    subscribe: () => () => undefined,
  });
  const engine = fakeSyncEngine({
    watch: empty,
    unheardRefusals: empty,
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
  });
  const router = {
    push: () => undefined,
    replace: () => undefined,
    back: () => undefined,
    canGoBack: () => false,
  };
  const [width, resize] = createSignal(320);
  const viewport = {
    get width() {
      return width();
    },
    height: 768,
  };
  renderWithI18n(() => (
    <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
      <TaskContext viewport={viewport} destination={router}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={engine}>
            <MutationClientContext
              value={{
                query: async () => [],
                mutate: async () => {
                  throw new Error('A preview must stay private');
                },
                drain: async () => undefined,
              }}
            >
              <ModerationProvider rules={shippedModerationRules()}>
                <AvatarEditorScreen />
              </ModerationProvider>
            </MutationClientContext>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </TaskContext>
    </ClockProvider>
  ));
  await screen.findByTestId('pet-preview');
  return { store, resize };
}

function choose(id: string) {
  screen.getByTestId(id).click();
  flush();
}

test('the open feature and pose stay with the draft when the phone and desktop layouts swap', async () => {
  const { resize } = await openStudio();
  choose('pet-style-bold');
  choose('pet-category');
  choose('pet-part-body');
  choose('pet-body-ember');
  choose('pet-poses');
  choose('pet-motion-wave');
  for (const width of [1024, 1023, 1440, 320]) {
    resize(width);
    flush();
    expect(screen.queryByRole('link', { name: 'Profile' }) !== null).toBe(
      width >= 1024
    );
    expect(screen.getByTestId('pet-category')).toHaveAccessibleName(
      'Customize Body · Ember'
    );
    expect(screen.getByTestId('pet-body-ember')).toBeChecked();
    expect(screen.getByTestId('pet-preview')).toHaveAttribute(
      'data-style',
      'bold'
    );
    expect(screen.getByTestId('pet-poses')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByTestId('pet-motion-wave')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  }
});

test('a different account starts a fresh studio without inheriting the preview, history or discard prompt', async () => {
  const { store } = await openStudio();
  choose('pet-style-bold');
  choose('pet-category');
  choose('pet-part-features');
  choose('pet-poses');
  choose('pet-motion-wave');
  choose(Handles.profileAvatarCancel);
  expect(screen.getByTestId(Handles.profileAvatarDiscardKeep)).toBeEnabled();
  for (const account of [second, first]) {
    await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, account);
    flush();
    expect(screen.queryByTestId(Handles.profileAvatarDiscardKeep)).toBeNull();
    expect(screen.getByTestId('pet-style-classic')).toBeChecked();
    expect(screen.getByTestId('pet-poses')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    choose('pet-tools');
    expect(screen.getByTestId('pet-undo')).toBeDisabled();
    expect(screen.getByTestId('pet-redo')).toBeDisabled();
    choose('pet-style-soft');
  }
});
