import { afterEach, expect, test } from 'bun:test';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { useContentAttempts } from '@product/game-puzzle-client/use-puzzle-pack-attempts';
import { cleanup, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { slowLocalEngine } from './slow-local-engine';

afterEach(cleanup);

const OWNER = '22222222-2222-4222-8222-222222222222';

type Row = Record<string, unknown>;

function historyBytes(rows: readonly Row[]): number {
  let bytes = 0;
  for (const row of rows) {
    const history = row['history'];
    if (typeof history === 'string') bytes += history.length;
  }
  return bytes;
}

function attemptRow(id: string, positionId: string) {
  return {
    id,
    owner_id: OWNER,
    game_id: 'pile',
    current_position_id: positionId,
    activity_order: 1,
    updated_at: '2026-12-18T00:00:00.000Z',
    deleted_at: null,
  };
}

function positionRow(id: string, attemptId: string, history: string) {
  return {
    id,
    attempt_id: attemptId,
    owner_id: OWNER,
    parent_id: null,
    history,
    deleted_at: null,
  };
}

function mount(openAttemptId: string | null) {
  const otherHistory = 'h'.repeat(50_000);
  const earlierMoves = ['one', 'two', 'three'].map((move) => `earlier-${move}`);
  const reads: { readonly sql: string; readonly bytes: number }[] = [];
  const observe = (query: Sql<Row>, rows: readonly Row[]): void => {
    if (!query.sql.includes('puzzle_content_positions')) return;
    reads.push({ sql: query.sql, bytes: historyBytes(rows) });
  };
  const local = slowLocalEngine(
    {
      puzzle_content_attempts: [
        attemptRow('open-attempt', 'open-pos'),
        attemptRow('other-attempt', 'other-pos'),
      ],
      puzzle_content_positions: [
        positionRow('open-pos', 'open-attempt', '{"entries":[]}'),
        ...earlierMoves.map((id) =>
          positionRow(id, 'other-attempt', otherHistory)
        ),
        positionRow('other-pos', 'other-attempt', otherHistory),
      ],
      puzzle_content_completions: [
        {
          id: 'done',
          attempt_id: 'open-attempt',
          owner_id: OWNER,
          deleted_at: null,
        },
      ],
    },
    observe
  );
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, OWNER);
  let read: ReturnType<typeof useContentAttempts> | undefined;
  function Probe(): JSX.Element {
    read = useContentAttempts(
      () => 'pile',
      () => openAttemptId
    );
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
  return { local, read, reads, otherHistory };
}

test('a move re-reads the open attempt and leaves other histories on disk', () => {
  const { local, read, reads, otherHistory } = mount('open-attempt');
  const ids = () =>
    read
      ?.library()
      .positions.map((position) => position.id)
      .toSorted();
  expect(ids()).toEqual(['open-pos', 'other-pos']);
  expect(
    read?.library().positions.find((position) => position.id === 'other-pos')
      ?.history
  ).toBe('');
  expect(reads.some((entry) => entry.sql.includes('SELECT p.*'))).toBe(false);
  for (const entry of reads)
    expect(entry.bytes).toBeLessThan(otherHistory.length);

  reads.length = 0;
  local.answer();
  expect(ids()).toEqual(['open-pos', 'other-pos']);
  for (const entry of reads)
    expect(entry.bytes).toBeLessThan(otherHistory.length);
});

test('the puzzle library still reads saved positions when no attempt is open', () => {
  const { read, otherHistory } = mount(null);
  const other = read
    ?.library()
    .positions.find((position) => position.id === 'other-pos');
  expect(other?.history).toBe(otherHistory);
});

test('the puzzle library reads where each attempt stands, not every move that led there', () => {
  const { local, read, reads, otherHistory } = mount(null);
  const ids = () =>
    read
      ?.library()
      .positions.map((position) => position.id)
      .toSorted();
  expect(ids()).toEqual(['open-pos', 'other-pos']);

  reads.length = 0;
  local.answer();
  expect(ids()).toEqual(['open-pos', 'other-pos']);
  expect(reads.length).toBeGreaterThan(0);
  for (const entry of reads)
    expect(entry.bytes).toBeLessThan(otherHistory.length * 2);
});
