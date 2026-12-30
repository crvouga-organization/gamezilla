import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Decision } from '@platform/policy-shared/decision';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import { PuzzlePackAttemptControls } from '@product/game-puzzle-client/puzzle-pack-attempt-controls';
import {
  PuzzlePackAttemptNext,
  PuzzlePackAttemptNextButton,
} from '@product/game-puzzle-client/puzzle-pack-attempt-next';
import {
  type AttemptPack,
  useAttemptPack,
} from '@product/game-puzzle-client/puzzle-pack-attempt-standing';
import { PuzzlePackOverviewView } from '@product/game-puzzle-client/puzzle-pack-overview';
import {
  PuzzlePackStageScreenView,
  type PuzzlePackStageScreenViewProps,
} from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { ContentRevision } from '@product/game-puzzle-shared/content-types';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import {
  type ContentGame,
  ContentGameProvider,
} from '@product/puzzle-draft-client/game-context';
import {
  PuzzlePacksLibraryProvider,
  type PuzzlePacksLibraryState,
} from '@product/puzzle-draft-client/puzzle-packs-library-context';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { syncEngineDouble } from '../../sync-engine-double';
import { StageProviders } from '../puzzle-feed/puzzle-feed-stage-providers';

afterEach(cleanup);

function unused(): never {
  throw new Error('Unexpected fixture access');
}

const attempt: ContentAttempt = {
  id: 'solved-attempt',
  owner_id: 'player',
  game_id: 'counting',
  puzzle_id: 'first',
  source_id: 'first-edition',
  mode: 'ordinary',
  pack_revision_id: 'pack-edition',
  current_position_id: 'solved-position',
  activity_order: 1,
  rules_version: 1,
  updated_at: '',
  deleted_at: null,
};

function revision(
  documentId: string,
  kind: ContentRevision['kind'],
  definition: string
): ContentRevision {
  return {
    id: `${documentId}-edition`,
    document_id: documentId,
    owner_id: 'publisher',
    game_id: attempt.game_id,
    kind,
    edition: 1,
    title: markWritten('puzzleTitle', documentId),
    description: markWritten('puzzleDescription', ''),
    difficulty: '',
    definition,
    rules_version: 1,
    deleted_at: null,
  };
}

const first = revision('first', 'puzzle', '{}');
const next = revision('next', 'puzzle', '{}');
const pack = revision(
  'pack',
  'pack',
  JSON.stringify({
    items: [first, next].map((item) => ({
      puzzleId: item.document_id,
      revisionId: item.id,
    })),
  })
);

const library: PuzzlePacksLibraryState = {
  content: () => ({
    documents: [],
    drafts: [],
    revisions: [pack, first, next],
  }),
  play: () => ({ attempts: [attempt], completions: [], positions: [] }),
  isLoading: unused,
  isFetching: unused,
  get pages() {
    return unused();
  },
};

function mount(
  content: () => JSX.Element,
  mutate: MutationClient['mutate'],
  open: ContentGame['open'],
  time = createHarnessClock()
): void {
  const engine = {
    ...syncEngineDouble(),
    watch: () => ({
      getSnapshot: () => [],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    status: {
      getSnapshot: () => INITIAL_SYNC_STATUS,
      subscribe: () => () => undefined,
    },
  };
  const game: ContentGame = {
    id: attempt.game_id,
    title: 'Counting',
    section: 'play',
    content: {
      get rules() {
        return unused();
      },
      rulesVersion: 1,
      history: 'snapshots',
    },
    get client() {
      return unused();
    },
    catalog: { byId: unused },
    open,
    back: unused,
  };
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const mutations: MutationClient = { query: unused, mutate, drain: unused };
  let id = 0;
  renderWithI18n(() => (
    <StageProviders time={time} viewport={{ width: 390, height: 844 }}>
      <SyncEngineProvider value={engine}>
        <SecureStorageStoreProvider value={store}>
          <MutationClientContext value={mutations}>
            <IdProvider createId={() => `new-id-${++id}`} random={() => 0.5}>
              <ContentGameProvider value={game}>
                <PuzzlePacksLibraryProvider value={library}>
                  <ModerationProvider rules={shippedModerationRules()}>
                    {content()}
                  </ModerationProvider>
                </PuzzlePacksLibraryProvider>
              </ContentGameProvider>
            </IdProvider>
          </MutationClientContext>
        </SecureStorageStoreProvider>
      </SyncEngineProvider>
    </StageProviders>
  ));
}

function mountSolvedPuzzle(
  place: PuzzlePackStageScreenViewProps['place'],
  mutate: MutationClient['mutate'],
  open: ContentGame['open']
): void {
  mount(
    () => {
      const current = useAttemptPack(
        () => attempt,
        () => true
      );
      return (
        <PuzzlePackStageScreenView
          status="ready"
          place={place}
          onOpen={unused}
          attempt={{
            id: attempt.id,
            sourceId: first.id,
            packRevisionId: pack.id,
            title: 'First puzzle',
            difficulty: '',
            description: '',
          }}
          pack={{ title: 'Test pack', position: 1, total: 2 }}
          playtest={false}
          saving={false}
          changeError={null}
          complete
          rulesChanged={false}
          unopenable={false}
          next={
            current().next ? (
              <PuzzlePackAttemptNextButton item={current().next} />
            ) : undefined
          }
          wayOn={<PuzzlePackAttemptNext attempt={attempt} pack={current()} />}
          onRetryChange={unused}
          onReturnToLibrary={unused}
        />
      );
    },
    mutate,
    open
  );
}

function barCommands(): (string | null)[] {
  const bar = document.querySelector('[data-component="GameCommandBar"]');
  expect(bar?.querySelector('[data-command-part="primary"]')).toBeNull();
  return [...(bar?.querySelectorAll('button') ?? [])].map((button) =>
    button.getAttribute('data-testid')
  );
}

function SolvingControls(props: {
  complete: boolean;
  pack: AttemptPack;
}): JSX.Element {
  const [error] = createSignal<string | null>(null);
  return (
    <PuzzlePackAttemptControls
      writer={{
        pending: () => false,
        error,
        expected: () => null,
        execute: unused,
        retry: unused,
      }}
      restart={{
        ask: unused,
        asking: () => false,
        close: unused,
        restart: unused,
        created: error,
        open: unused,
        replaying: () => false,
        playAgain: unused,
      }}
      progress={{ complete: props.complete, canUndo: true, canRedo: false }}
      unreadable={false}
      hint={{ disabled: () => props.complete, run: unused }}
      pack={props.pack}
    />
  );
}

function SolvingPuzzle(props: {
  complete: boolean;
  solved: ContentAttempt;
}): JSX.Element {
  const current = useAttemptPack(
    () => props.solved,
    () => props.complete
  );
  return (
    <PuzzlePackStageScreenView
      status="ready"
      place={{ screen: 'attempt' }}
      onOpen={unused}
      attempt={{
        id: props.solved.id,
        sourceId: first.id,
        packRevisionId: props.solved.pack_revision_id,
        title: 'First puzzle',
        difficulty: '',
        description: '',
      }}
      playtest={false}
      saving={false}
      changeError={null}
      complete={props.complete}
      rulesChanged={false}
      unopenable={false}
      next={
        current().next ? (
          <PuzzlePackAttemptNextButton item={current().next} />
        ) : undefined
      }
      controls={<SolvingControls complete={props.complete} pack={current()} />}
      onRetryChange={unused}
      onReturnToLibrary={unused}
    />
  );
}

// regression: solving-a-puzzle-squeezes-the-command-bar
test.each([
  { of: 'a pack puzzle', solved: attempt, step: 'content-board-next-puzzle' },
  {
    of: 'a puzzle on its own',
    solved: { ...attempt, pack_revision_id: null },
    step: 'content-hint',
  },
])(
  'solving $of keeps every command where it was even while the solved modal is open',
  async ({ solved, step }) => {
    const time = createHarnessClock();
    const [complete, setComplete] = createSignal(false);
    mount(
      () => <SolvingPuzzle complete={complete()} solved={solved} />,
      unused,
      unused,
      time
    );
    const before = [
      'content-undo',
      'content-redo',
      'content-hint',
      'content-restart',
      'content-open-progress',
    ];
    const expected = before.map((id) => (id === 'content-hint' ? step : id));
    expect(barCommands()).toEqual(before);

    setComplete(true);
    flush();
    await waitFor(() => expect(barCommands()).toEqual(expected));

    time.clock.advance(1250);
    flush();
    expect(screen.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible();
    expect(barCommands()).toEqual(expected);

    fireEvent.click(screen.getByTestId('game-result-close'));
    expect(screen.queryByRole('dialog', { name: 'Puzzle solved' })).toBeNull();
    expect(barCommands()).toEqual(expected);
  }
);

// regression: relabelling-progress-shifts-the-layout
test('solving a puzzle on its own never rewrites the Progress label in place', async () => {
  const [complete, setComplete] = createSignal(false);
  mount(
    () => (
      <SolvingPuzzle
        complete={complete()}
        solved={{ ...attempt, pack_revision_id: null }}
      />
    ),
    unused,
    unused
  );
  const label = within(screen.getByTestId('content-open-progress')).getByText(
    'Progress'
  ).firstChild;

  setComplete(true);
  flush();

  await waitFor(() =>
    expect(screen.getByTestId('content-open-progress').textContent).toBe(
      'What next'
    )
  );
  expect(label?.textContent).toBe('Progress');
});

test('the pack overview shows a retry toast only for a non-empty failure', () => {
  const [failure, setFailure] = createSignal('');
  const onRetry = mock(() => undefined);
  const puzzle = {
    puzzleId: next.document_id,
    revisionId: next.id,
    title: 'Next puzzle',
    status: 'unplayed',
    attemptId: null,
  } as const;
  renderWithI18n(() => (
    <StageProviders viewport={{ width: 390, height: 844 }}>
      <PuzzlePackOverviewView
        pack={{
          items: [puzzle],
          completedCount: 0,
          total: 1,
          complete: false,
          next: puzzle,
        }}
        loading={false}
        failure={failure()}
        onRetry={onRetry}
        onReturnToLibrary={unused}
        onOpen={unused}
      />
    </StageProviders>
  ));

  expect(screen.queryAllByTestId('content-play-failed')).toHaveLength(0);
  expect(screen.queryAllByRole('button', { name: 'Retry' })).toHaveLength(0);

  const message = 'The local device could not save the attempt.';
  setFailure(message);
  flush();
  const notice = screen.getByTestId('content-play-failed');
  expect(notice.textContent).toContain('The puzzle was not started');
  expect(notice.textContent).toContain(message);
  fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test.each([
  { place: 'attempt', testId: 'content-board-next-puzzle' },
  { place: 'progress', testId: 'content-next-puzzle' },
] as const)(
  'Next puzzle on $place waits for the start and lets the player retry a failed start',
  async ({ place, testId }) => {
    type Result = Awaited<ReturnType<MutationClient['mutate']>>;
    const start = Promise.withResolvers<Result>();
    const retry = Promise.withResolvers<Result>();
    const mutate = mock<MutationClient['mutate']>(() => retry.promise);
    mutate.mockImplementationOnce(() => start.promise);
    const open = mock(() => undefined);
    mountSolvedPuzzle({ screen: place }, mutate, open);

    const button = screen.getByTestId(testId);
    expect(screen.queryByTestId('content-play-failed')).toBeNull();
    fireEvent.click(button);
    flush();
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(mutate).toHaveBeenCalledTimes(1);

    const message = 'The local device could not save the attempt.';
    start.resolve({
      ok: false,
      failures: [{ rule: 'storage', code: 'WRITE_FAILED', message }],
    });
    const notice = await screen.findByTestId('content-play-failed');
    expect(notice.textContent).toContain('The puzzle was not started');
    expect(notice.textContent).toContain(message);
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(open).not.toHaveBeenCalled();

    const retryButton = within(notice).getByRole('button', { name: 'Retry' });
    if (place === 'attempt') {
      const dialog = screen.getByRole('dialog', { name: 'Puzzle solved' });
      expect(dialog.contains(notice)).toBe(true);
      expect(within(dialog).getByRole('button', { name: 'Retry' })).toBe(
        retryButton
      );
      expect(dialog.contains(button)).toBe(true);
      button.focus();
      expect(document.activeElement === button).toBe(true);
      await userEvent.tab();
      expect(document.activeElement === retryButton).toBe(true);
    }
    fireEvent.click(retryButton);
    flush();
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate.mock.calls[1]?.[0].name).toBe('startPuzzleAttempt');
    expect(mutate.mock.calls[1]?.[1]).toMatchObject({
      revisionId: next.id,
      packRevisionId: pack.id,
    });
    retry.resolve({ ok: true, mutationId: 'retry' });
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith({
        kind: 'attempt',
        attemptId: 'new-id-3',
      })
    );
  }
);

// regression: puzzle-limit-shows-raw-code
test('reaching the daily limit says so in words instead of naming the quota', async () => {
  const denied: Decision = {
    allowed: false,
    reason: 'quota_exhausted',
    unlockRef: `${ACTION.puzzlePlayStart}#quota_exhausted`,
    policyVersion: 'test',
  };
  mountSolvedPuzzle(
    { screen: 'attempt' },
    async () => ({
      ok: false,
      failures: [
        {
          rule: 'mutation',
          code: 'quota_exhausted',
          message: `Quota ${ACTION.puzzlePlayStart} denied.`,
          meta: { decision: denied },
        },
      ],
    }),
    unused
  );
  fireEvent.click(await screen.findByTestId('content-board-next-puzzle'));
  const notice = await screen.findByTestId('content-play-failed');
  expect(notice.textContent).toContain(
    "You've reached today's puzzle limit. Come back at midnight UTC."
  );
  expect(document.body.textContent).not.toContain('denied');
});
