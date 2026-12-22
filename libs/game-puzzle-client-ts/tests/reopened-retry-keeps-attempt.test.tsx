import { afterEach, expect, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { usePuzzleInteractionRecorder } from '@libs/game-puzzle-client-ts/use-puzzle-interaction-recorder';
import type {
  PuzzleInteractionKind,
  PuzzleInteractionRow,
} from '@libs/game-puzzle-shared-ts/interaction-entities';
import {
  LoggerProvider,
  type LoggerProviderProps,
} from '@pkgs/logger-client-ts/solid';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);
function silentLogger(): LoggerProviderProps['value'] {
  const logger: LoggerProviderProps['value'] = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => logger,
  };
  return logger;
}

const ALICE = '22222222-2222-4222-8222-222222222222';

function played(...kinds: PuzzleInteractionKind[]): PuzzleInteractionRow[] {
  return kinds.map((kind, index) => ({
    puzzleId: 'fork',
    puzzleRating: 1500,
    kind,
    solveIdx: 1,
    uci: kind === 'moved' ? 'a2a1' : null,
    correct: kind === 'moved' ? false : null,
    at: `2026-12-22T10:00:0${index}.000Z`,
  }));
}

async function startsWrittenOnOpening(room: {
  readonly rows: readonly PuzzleInteractionRow[];
  readonly attemptDecided: boolean;
}) {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, ALICE);
  const written: string[] = [];
  function Probe() {
    usePuzzleInteractionRecorder({
      puzzleId: () => 'fork',
      puzzleRating: () => 1500,
      puzzleRatingDeviation: () => 80,
      status: () => 'solving',
      solveIdx: () => 1,
      interactions: () => room.rows,
      interactionsReady: () => true,
      canRecord: () => true,
      attemptKey: () => 'attempt-1',
      attemptDecided: () => room.attemptDecided,
    });
    return null;
  }
  render(() => (
    <LoggerProvider value={silentLogger()}>
      <IdProvider createId={() => 'row-1'} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <MutationClientContext
            value={{
              query: async () => [],
              drain: async () => undefined,
              mutate: async (mutation) => {
                written.push(mutation.name);
                return { ok: true, mutationId: 'm-1' };
              },
            }}
          >
            <Probe />
          </MutationClientContext>
        </SecureStorageStoreProvider>
      </IdProvider>
    </LoggerProvider>
  ));
  flush();
  await Promise.resolve();
  return written.length;
}

test('opening a puzzle nobody has played yet starts an attempt', async () => {
  expect(
    await startsWrittenOnOpening({ rows: [], attemptDecided: false })
  ).toBe(1);
});

// regression: reopened-retry-starts-second-attempt
test('reopening a puzzle being retried after a wrong move keeps its attempt', async () => {
  expect(
    await startsWrittenOnOpening({
      rows: played('started', 'moved', 'failed'),
      attemptDecided: true,
    })
  ).toBe(0);
});
