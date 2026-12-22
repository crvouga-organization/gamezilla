import { afterEach, expect, test } from 'bun:test';
import {
  ContentPackChallenges,
  type LibraryDaily,
  LibraryPlayerProvider,
} from '@libs/game-puzzle-client-ts/content-daily-challenge';
import { ContentPlayPacksView } from '@libs/game-puzzle-client-ts/content-library-hub-view';
import type { ContentPlay } from '@libs/game-puzzle-client-ts/use-content-play';
import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import { platformEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import {
  type DailyResultRow,
  dailyStanding,
} from '@libs/game-puzzle-shared-ts/daily-results';
import { indexPacks } from '@libs/game-puzzle-shared-ts/pack-progress';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { ContentGameProvider } from '@libs/puzzle-draft-client-ts/game-context';
import { ContentLibraryProvider } from '@libs/puzzle-draft-client-ts/library-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  FIRST_DAILY_DAY,
  UTC_DAY_MS,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { VIEW } from './content-library-fixtures';
import { dailyVisibility } from './daily-visibility';
import { packFixture } from './pack-replay-fixture';

afterEach(cleanup);

const day = (days: number) => (FIRST_DAILY_DAY + days) * UTC_DAY_MS;

const game: PuzzleContent = {
  rulesVersion: 1,
  daily: [{ firstNumber: 1, puzzleIds: ['one', 'two'] }],
  rules: {
    initial: () => ({ accepted: true, state: 'start' }),
    validateDefinition: () => ({ valid: true }),
    validateState: () => ({ valid: true }),
    complete: (_, state) => state === 'done',
    apply: () => ({ accepted: true, state: 'done' }),
  },
};
const gameId = 'puzzle-game';
const editions = platformEditions(gameId, game, [
  {
    id: 'count',
    title: 'Numbers',
    description: '',
    puzzles: ['One', 'Two'].map((title) => ({
      id: title.toLowerCase(),
      title,
      description: '',
      difficulty: 'Easy',
      definition: title,
      witness: [],
    })),
  },
]);

function earlierCredit(): AttemptLibrary['completions'] {
  const [, one] = editions.revisions;
  if (!one) throw new Error('missing daily challenge');
  return [
    {
      id: 'completion',
      owner_id: 'me',
      puzzle_id: one.document_id,
      puzzle_revision_id: one.id,
      attempt_id: 'older',
      position_id: 'finish',
      statistics: '{}',
      deleted_at: null,
    },
  ];
}

function firstDayResult(): DailyResultRow {
  const solvedAt = new Date(day(0) + 3_600_000).toISOString();
  return {
    id: 'result',
    owner_id: 'me',
    game_id: gameId,
    day: FIRST_DAILY_DAY,
    puzzle_id: 'one',
    outcome: 'solved',
    moves: 5,
    duration_ms: 72_000,
    hints: 0,
    stars: 3,
    started_at: solvedAt,
    finished_at: solvedAt,
    solved_at: solvedAt,
  };
}

function libraryDaily(
  rows: () => readonly DailyResultRow[] = () => [],
  shared: number[] = []
): LibraryDaily {
  return {
    standing: (today) => dailyStanding(rows(), gameId, today, today),
    share: (standing) => shared.push(standing.number),
    openDays: () => undefined,
  };
}

function mountDaily(
  player: ContentPlay,
  play: () => AttemptLibrary,
  visibility?: ReturnType<typeof dailyVisibility>,
  startMs = day(1) - 1,
  daily = libraryDaily(),
  shipped: Pick<typeof editions, 'documents' | 'revisions'> = editions
) {
  const { clock, timers } = createHarnessClock({ startMs });
  const { data, context } = packFixture(gameId, game, play, () => ({
    ...shipped,
    drafts: [],
  }));
  const rules = shippedModerationRules();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} visibility={visibility}>
      <ModerationProvider rules={rules}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <ContentGameProvider value={context}>
            <ContentLibraryProvider value={data}>
              <LibraryPlayerProvider
                value={{
                  ...player,
                  daily,
                  packIndex: () =>
                    indexPacks(data.content(), play(), {
                      owner: 'me',
                      gameId,
                      rulesVersion: game.rulesVersion,
                    }),
                }}
              >
                <ContentPackChallenges
                  renderPreview={(definition) => (
                    <Observation testId="preview">{definition}</Observation>
                  )}
                />
              </LibraryPlayerProvider>
            </ContentLibraryProvider>
          </ContentGameProvider>
        </TaskContext>
      </ModerationProvider>
    </ClockProvider>
  ));
  flush();
  return clock;
}

test('the daily card shows its number, result and run, and moves on at UTC midnight', () => {
  const [pack, one, two] = editions.revisions;
  if (!pack || !one || !two) throw new Error('missing pack editions');
  const [rows, setRows] = createSignal<readonly DailyResultRow[]>([]);
  const opened: unknown[] = [];
  const shared: number[] = [];
  const clock = mountDaily(
    {
      allowed: () => true,
      starting: () => null,
      failure: () => null,
      retry: () => undefined,
      play: (...args) => opened.push(args),
    },
    () => ({ attempts: [], positions: [], completions: [] }),
    undefined,
    undefined,
    libraryDaily(rows, shared)
  );
  const button = () => screen.getByTestId('content-daily-play');
  const share = () => screen.getByTestId('content-daily-share');
  const card = () => screen.getByTestId('content-daily-challenge').textContent;
  const streak = () => screen.getByTestId('content-daily-streak').textContent;
  const preview = () => screen.getByTestId('preview').textContent;
  expect(card()).toContain('Daily puzzle No. 1');
  expect(preview()).toBe('One');
  expect(screen.getByRole('status').textContent).toBe('One · Not played yet');
  expect(streak()).toBe("Solve today's puzzle to start a run.");
  expect(share().hasAttribute('disabled')).toBe(true);
  setRows([firstDayResult()]);
  flush();
  expect(button().textContent).toBe('Play again');
  expect(screen.getByRole('status').textContent).toBe(
    'One · 3 stars · 5 moves · 1:12'
  );
  expect(streak()).toBe("1 day in a row. That's your best yet.");
  fireEvent.click(share());
  expect(shared).toEqual([1]);
  fireEvent.click(button());
  clock.advance(1);
  flush();
  expect(card()).toContain('Daily puzzle No. 2');
  expect(preview()).toBe('Two');
  expect(screen.getByRole('status').textContent).toBe('Two · Not played yet');
  expect(button().textContent).toBe('Play daily puzzle');
  expect(streak()).toBe("1 day in a row. Solve today's puzzle to add one.");
  fireEvent.click(button());
  expect(opened).toEqual([
    [one.id, pack.id, day(0)],
    [two.id, pack.id, day(1)],
  ]);
  clock.advance(86_400_000);
  flush();
  expect(preview()).toBe('One');
  expect(button().textContent).toBe('Play daily puzzle');
  expect(streak()).toBe("Solve today's puzzle to start a run.");
});

test('before a pack arrives the daily card keeps its place and cannot be played', () => {
  mountDaily(
    {
      allowed: () => true,
      starting: () => null,
      failure: () => null,
      retry: () => undefined,
      play: () => undefined,
    },
    () => ({ attempts: [], positions: [], completions: [] }),
    undefined,
    undefined,
    libraryDaily(),
    { documents: [], revisions: [] }
  );
  expect(screen.getByTestId('content-daily-challenge').textContent).toContain(
    "Getting today's puzzle…"
  );
  expect(
    screen.getByTestId('content-daily-play').hasAttribute('disabled')
  ).toBe(true);
});

test('after a suspended or closed app skips midnight the pack preview and action use the current UTC date', () => {
  const [pack, one, two] = editions.revisions;
  if (!pack || !one || !two) throw new Error('missing pack editions');
  const visibility = dailyVisibility();
  const opened: unknown[] = [];
  const visit = (now: number) =>
    mountDaily(
      {
        allowed: () => true,
        starting: () => null,
        failure: () => null,
        retry: () => undefined,
        play: (...args) => opened.push(args),
      },
      () => ({ attempts: [], positions: [], completions: [] }),
      visibility,
      now
    );
  const preview = () => screen.getByTestId('preview').textContent;
  const play = () => fireEvent.click(screen.getByTestId('content-daily-play'));
  const clock = visit(day(1) - 1);
  expect(preview()).toBe('One');
  visibility.set(false);
  clock.reset(day(3) + 1);
  visibility.set(true);
  expect(preview()).toBe('Two');
  play();
  expect(clock.pendingOneShotCount()).toBe(1);
  expect(clock.nextDueAt()).toBe(day(3) + 60_000);
  visibility.set(false);
  expect(clock.nextDueAt()).toBeNull();
  cleanup();
  expect(visibility.subscribers()).toBe(0);
  const reopened = visit(day(4));
  expect(reopened.nextDueAt()).toBeNull();
  visibility.set(true);
  expect(preview()).toBe('One');
  play();
  expect(opened).toEqual([
    [two.id, pack.id, day(3)],
    [one.id, pack.id, day(4)],
  ]);
});

function savedBoard(state: string): AttemptLibrary {
  const [pack, one] = editions.revisions;
  if (!pack || !one) throw new Error('missing daily challenge');
  return {
    attempts: [
      {
        id: 'active',
        owner_id: 'me',
        game_id: gameId,
        puzzle_id: one.document_id,
        source_id: one.id,
        pack_revision_id: pack.id,
        mode: 'ordinary',
        rules_version: game.rulesVersion,
        activity_order: 2,
        current_position_id: 'current',
        created_at: new Date(day(0)).toISOString(),
        updated_at: '',
        deleted_at: null,
      },
    ],
    positions: [
      {
        id: 'current',
        owner_id: 'me',
        attempt_id: 'active',
        parent_id: null,
        history: JSON.stringify({
          entries: [{ action: null, state }],
          cursor: 0,
        }),
        conflicted: false,
        deleted_at: null,
      },
    ],
    completions: [],
  };
}

test('the daily announces a started try and its practice separately from its countdown', () => {
  const [pack, one] = editions.revisions;
  if (!pack || !one) throw new Error('missing daily challenge');
  const [play, update] = createSignal(savedBoard('start'));
  const [rows, setRows] = createSignal<readonly DailyResultRow[]>([]);
  const clock = mountDaily(
    {
      allowed: () => true,
      starting: () => null,
      failure: () => null,
      retry: () => undefined,
      play: () => undefined,
    },
    play,
    undefined,
    day(1) - 61 * 60_000,
    libraryDaily(rows)
  );
  const status = screen.getByRole('status');
  const card = screen.getByTestId('content-daily-challenge');
  const button = screen.getByTestId('content-daily-play');
  expect(status.getAttribute('aria-live')).toBe('polite');
  expect(status.textContent).toBe('One · In progress');
  expect(button.textContent).toBe('Continue daily puzzle');
  expect(card.textContent).toContain('Next puzzle in 1 h 1 min · 00:00 UTC');
  clock.advance(60_000);
  flush();
  expect(card.textContent).toContain('Next puzzle in 1 h · 00:00 UTC');
  update(savedBoard('done'));
  setRows([firstDayResult()]);
  flush();
  expect(status.textContent).toBe('One · 3 stars · 5 moves · 1:12');
  expect(button.textContent).toBe('Play again');
  update(savedBoard('start'));
  clock.advance(3_599_999);
  flush();
  expect(card.textContent).toContain('Next puzzle within 1 min · 00:00 UTC');
  expect(status.textContent).toBe('One · 3 stars · 5 moves · 1:12');
  expect(button.textContent).toBe('Continue practice');
  clock.advance(1);
  flush();
  expect(status.textContent).toBe('Two · Not played yet');
  expect(card.textContent).toContain('Next puzzle in 24 h · 00:00 UTC');
  expect(button.textContent).toBe('Play daily puzzle');
});

function practiceHistory(state: string, stars: number): AttemptLibrary {
  const saved = savedBoard(state);
  return {
    ...saved,
    attempts: saved.attempts.map((row) => ({
      ...row,
      updated_at: new Date(day(0) + 36_000_000).toISOString(),
    })),
    completions: earlierCredit().map((row) => ({
      ...row,
      statistics: JSON.stringify({ stars }),
    })),
  };
}

test('practice opens a lower scoring puzzle in its pack, resumes a replay and updates as the daily changes', () => {
  const [pack, one] = editions.revisions;
  if (!pack || !one) throw new Error('missing puzzle');
  const [play, update] = createSignal(practiceHistory('done', 1));
  const [starting, setStarting] = createSignal<string | null>(null);
  const opened: unknown[] = [];
  const clock = mountDaily(
    {
      allowed: () => true,
      starting,
      failure: () => null,
      retry: () => undefined,
      play: (puzzle, packId) => opened.push([puzzle, packId]),
    },
    play
  );
  const card = () => screen.queryByTestId('content-pack-practice');
  expect(card()).toBeNull();
  clock.advance(1);
  flush();
  expect(card()?.textContent).toContain('One · Numbers');
  expect(card()?.textContent).toContain('Your best is 1 of 3 stars');
  fireEvent.click(screen.getByRole('button', { name: 'Practice now' }));
  update(practiceHistory('start', 2));
  flush();
  expect(card()?.textContent).toContain('Replay in progress');
  expect(card()?.textContent).toContain('2 of 3 stars on scored puzzles');
  const resume = screen.getByRole('button', { name: 'Continue practice' });
  setStarting(one.id);
  flush();
  expect(resume.hasAttribute('disabled')).toBe(true);
  setStarting(null);
  flush();
  fireEvent.click(resume);
  expect(opened).toEqual([
    [one.id, pack.id],
    [one.id, pack.id],
  ]);
  update(practiceHistory('done', 3));
  flush();
  expect(card()).toBeNull();
});

test('a perfect score comes back for review after a week, only when allowed and visible', () => {
  const [allowed, setAllowed] = createSignal(true);
  const visibility = dailyVisibility();
  const clock = mountDaily(
    {
      allowed,
      starting: () => null,
      failure: () => null,
      retry: () => undefined,
      play: () => undefined,
    },
    () => practiceHistory('done', 3),
    visibility,
    day(5)
  );
  const card = () => screen.queryByTestId('content-pack-practice');
  expect(card()).toBeNull();
  visibility.set(false);
  clock.reset(day(7));
  expect(card()).toBeNull();
  visibility.set(true);
  expect(card()?.textContent).toContain('Last played 7 days ago');
  setAllowed(false);
  flush();
  expect(card()).toBeNull();
  expect(screen.queryByTestId('content-pack-challenges')).toBeNull();
});

function mountPlayPacksWithChallenges() {
  const { clock, timers } = createHarnessClock({ startMs: day(1) });
  const play = () => practiceHistory('done', 1);
  const { data, context } = packFixture(gameId, game, play, () => ({
    ...editions,
    drafts: [],
  }));
  const pack = (id: string, completed: number) => ({
    id,
    document_id: `doc-${id}`,
    kind: 'pack' as const,
    title: `Pack ${id}`,
    description: '',
    difficulty: '',
    progress: { completed, total: 4 },
  });
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ModerationProvider rules={shippedModerationRules()}>
        <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
          <ContentGameProvider value={context}>
            <ContentLibraryProvider value={data}>
              <LibraryPlayerProvider
                value={{
                  allowed: () => true,
                  starting: () => null,
                  failure: () => null,
                  retry: () => undefined,
                  play: () => undefined,
                  daily: libraryDaily(),
                  packIndex: () =>
                    indexPacks(data.content(), play(), {
                      owner: 'me',
                      gameId,
                      rulesVersion: game.rulesVersion,
                    }),
                }}
              >
                <ContentPlayPacksView
                  view={{
                    ...VIEW,
                    bundledPacks: [pack('done', 4), pack('active', 2)],
                    published: [],
                  }}
                />
              </LibraryPlayerProvider>
            </ContentLibraryProvider>
          </ContentGameProvider>
        </TaskContext>
      </ModerationProvider>
    </ClockProvider>
  ));
  flush();
}

test('Play puzzles leads with one Continue card, groups daily and practice into one compact panel, and keeps Packs right below', () => {
  mountPlayPacksWithChallenges();

  const resume = screen.getByTestId('content-pack-continue-card');
  const panel = screen.getByTestId('content-pack-challenges');
  const daily = screen.getByTestId('content-daily-challenge');
  const practice = screen.getByTestId('content-pack-practice');
  const packs = screen.getByTestId('content-starter-packs');

  expect(
    resume.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(
    panel.compareDocumentPosition(packs) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(panel.contains(daily)).toBe(true);
  expect(panel.contains(practice)).toBe(true);
  expect(panel.querySelectorAll('.panelItem')).toHaveLength(2);
  expect(
    Array.from(document.querySelectorAll('[data-component="Card"]'))
  ).toEqual([resume]);
  expect(daily.closest('[data-component="Card"]')).toBeNull();
  expect(practice.closest('[data-component="Card"]')).toBeNull();

  for (const id of [
    'content-pack-continue',
    'content-daily-play',
    'content-practice-play',
  ]) {
    const button = screen.getByTestId(id);
    expect(button.classList.contains('w-full')).toBe(false);
    expect(button.classList.contains('self-stretch')).toBe(false);
  }
});
