import { afterEach, expect, test } from 'bun:test';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { useContentAttempts } from '@product/game-puzzle-client/use-puzzle-pack-attempts';
import { cleanup, render } from '@solidjs/testing-library';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

function credit(owner: string) {
  return {
    id: 'done',
    owner_id: owner,
    attempt_id: 'uncached-attempt',
    puzzle_revision_id: 'first-puzzle',
    puzzle_id: 'first',
    position_id: 'solved-position',
    statistics: '{}',
    deleted_at: null,
  };
}

test('a synced completion counts when its original attempt is outside the local cache', () => {
  const owner = '22222222-2222-4222-8222-222222222222';
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, owner);
  const completion = credit(owner);
  const local = slowLocalEngine({
    puzzle_content_attempts: [
      {
        id: 'other-game',
        owner_id: owner,
        game_id: 'other',
        current_position_id: 'other-position',
        activity_order: 1,
        updated_at: '',
        deleted_at: null,
      },
      {
        id: 'current-attempt',
        owner_id: owner,
        game_id: 'pile',
        current_position_id: 'current-position',
        activity_order: 1,
        updated_at: '',
        deleted_at: null,
      },
    ],
    puzzle_content_positions: [
      {
        id: 'current-position',
        attempt_id: 'current-attempt',
        owner_id: owner,
        deleted_at: null,
      },
    ],
    puzzle_content_completions: [
      completion,
      { ...completion, id: 'different', attempt_id: 'other-game' },
      { ...completion, id: 'other-owner', owner_id: 'someone-else' },
      { ...completion, id: 'deleted', deleted_at: '2026-01-01' },
    ],
  });
  let read: ReturnType<typeof useContentAttempts> | undefined;
  function Probe() {
    read = useContentAttempts(() => 'pile');
    return null;
  }
  render(() => (
    <SecureStorageStoreProvider value={store}>
      <local.Provider>
        <Probe />
      </local.Provider>
    </SecureStorageStoreProvider>
  ));
  local.answer();
  expect(read?.library().completions).toEqual([completion]);
});
